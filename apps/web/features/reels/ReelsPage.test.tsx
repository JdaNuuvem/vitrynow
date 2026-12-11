import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReelView } from "@meucardapio/shared-types";
import { useCurrentRole } from "@/core/session/useCurrentRole";
import { apiFetch } from "@/lib/api";
import { ReelsPage } from "./ReelsPage";

const router = { push: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/core/session/useCurrentRole", () => ({ useCurrentRole: vi.fn() }));
vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));

const categories = [{ name: "Cozinha", products: [
  { id: "p1", name: "Salmão", priceCents: 3200, imageUrl: null },
  { id: "p2", name: "Café gelado", priceCents: 900, imageUrl: null },
  { id: "p/3", name: "Torta de maçã", priceCents: 1400, imageUrl: null },
] }];
vi.mock("@/features/shell/StoreProvider", () => ({
  useStore: () => ({ slug: "cozinha" }),
  useStoreCatalog: () => ({ categories, error: null }),
  useStoreActions: () => ({ refreshCatalog: vi.fn() }),
}));

function reel(productId: string, status: ReelView["status"]): ReelView {
  return {
    id: `video/${productId}`, productId, status, bytes: 3000, durationMs: 8000, width: 720, height: 1280,
    videoUrl: status === "PROCESSING" ? null : "/video.mp4", posterUrl: null, errorCode: null, errorMessage: null,
    createdAt: "2026-11-28T12:00:00Z", publishedAt: status === "PUBLISHED" ? "2026-11-28T13:00:00Z" : null,
  };
}

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
const request = vi.mocked(apiFetch);
const writes = () => request.mock.calls.filter(([, options]) => options?.method === "POST");
const list = () => [reel("p1", "READY"), reel("p2", "PUBLISHED")];
const row = (name: string) => within(screen.getByText(name).closest("li")!);

beforeEach(() => {
  vi.clearAllMocks();
  request.mockReset();
  vi.mocked(useCurrentRole).mockReturnValue("OWNER");
});

describe("painel de Reels", () => {
  it("combina busca sem acentos e situação e limpa os dois filtros", async () => {
    request.mockImplementation(async () => json({ reels: list() }));
    render(<ReelsPage />);
    await screen.findByText("Salmão");
    const search = screen.getByRole("searchbox", { name: "Buscar prato" });
    const filter = screen.getByRole("combobox", { name: "Situação" });
    fireEvent.change(search, { target: { value: "  SALMAO  " } });
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    expect(row("Salmão").getByText("Pronto para publicar")).toBeVisible();
    fireEvent.change(filter, { target: { value: "PUBLISHED" } });
    expect(screen.getByText("Nenhum prato encontrado")).toBeVisible();
    fireEvent.change(search, { target: { value: "" } });
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    expect(row("Café gelado").getByText("No cardápio")).toBeVisible();
    fireEvent.change(filter, { target: { value: "empty" } });
    expect(row("Torta de maçã").getByText("Sem vídeo")).toBeVisible();
    fireEvent.change(search, { target: { value: "salmão" } });
    fireEvent.click(screen.getByRole("button", { name: "Limpar filtros" }));
    expect(filter).toHaveValue("all");
    expect(search).toHaveValue("");
    expect(screen.getAllByRole("listitem")).toHaveLength(3);
  });

  it("o dono publica, aguarda uma única requisição e tira o vídeo do cardápio", async () => {
    let published = false;
    let release!: () => void;
    const pending = new Promise<void>((resolve) => { release = resolve; });
    request.mockImplementation(async (path, options) => {
      if (options?.method !== "POST") return json({ reels: [reel("p1", published ? "PUBLISHED" : "READY")] });
      if (path.endsWith("/publish")) { await pending; published = true; }
      if (path.endsWith("/unpublish")) published = false;
      return json({ reel: reel("p1", published ? "PUBLISHED" : "READY") });
    });
    render(<ReelsPage />);
    const publish = await screen.findByRole("button", { name: "Publicar no cardápio" });
    act(() => { publish.click(); publish.click(); });
    expect(publish).toBeDisabled();
    expect(writes()).toEqual([["/api/reels/video%2Fp1/publish", expect.objectContaining({ method: "POST", body: "{}" })]]);
    await act(async () => release());
    const unpublish = await screen.findByRole("button", { name: "Tirar do cardápio" });
    expect(screen.getByRole("link", { name: "Ver vídeos no cardápio" })).toHaveAttribute("href", "/loja/cozinha?reels=1");
    fireEvent.click(unpublish);
    await screen.findByRole("button", { name: "Publicar no cardápio" });
    expect(writes().map(([path]) => path)).toEqual(["/api/reels/video%2Fp1/publish", "/api/reels/video%2Fp1/unpublish"]);
    expect(screen.queryByRole("link", { name: "Ver vídeos no cardápio" })).not.toBeInTheDocument();
  });

  it.each(["OWNER", "STAFF"] as const)("%s pode enviar vídeo no limite de 50 MB para o prato selecionado", async (role) => {
    vi.mocked(useCurrentRole).mockReturnValue(role);
    let uploaded = false;
    request.mockImplementation(async (_path, options) => {
      if (options?.method === "POST") { uploaded = true; return json({ status: "PROCESSING" }, 202); }
      return json({ reels: uploaded ? [...list(), reel("p/3", "PROCESSING")] : list() });
    });
    const { container } = render(<ReelsPage />);
    await screen.findByText("Torta de maçã");
    if (role === "STAFF") {
      expect(screen.queryByRole("button", { name: "Publicar no cardápio" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Tirar do cardápio" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Remover" })).not.toBeInTheDocument();
      expect(row("Salmão").getByRole("button", { name: "Ver vídeo" })).toBeEnabled();
    }
    fireEvent.click(row("Torta de maçã").getByRole("button", { name: "Enviar vídeo" }));
    const file = new File(["vídeo"], "torta.mov", { type: "video/quicktime" });
    Object.defineProperty(file, "size", { value: 50 * 1024 * 1024 });
    fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [file] } });
    await row("Torta de maçã").findByText("Preparando…");
    expect(writes()).toHaveLength(1);
    const [path, options] = writes()[0];
    expect(path).toBe("/api/reels?productId=p%2F3");
    expect(options?.body).toBeInstanceOf(FormData);
    expect((options?.body as FormData).get("file")).toBe(file);
  });

  it("recusa o arquivo acima de 50 MB antes do envio e permite tentar outro", async () => {
    request.mockImplementation(async () => json({ reels: list() }));
    const { container } = render(<ReelsPage />);
    await screen.findByText("Torta de maçã");
    fireEvent.click(row("Torta de maçã").getByRole("button", { name: "Enviar vídeo" }));
    const file = new File(["vídeo"], "longo.mp4", { type: "video/mp4" });
    Object.defineProperty(file, "size", { value: 50 * 1024 * 1024 + 1 });
    fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [file] } });
    expect(screen.getByText(/O vídeo passa de 50 MB/)).toBeVisible();
    expect(writes()).toHaveLength(0);
    expect(row("Torta de maçã").getByRole("button", { name: "Enviar vídeo" })).toBeEnabled();
  });

  it.each([[402, "Os Reels fazem parte dos planos pagos"], [404, "Os Reels ainda não estão ligados"]] as const)(
    "exibe o bloqueio %i e não oferece mutações", async (status, title) => {
      request.mockImplementation(async () => json({ error: "Indisponível" }, status));
      render(<ReelsPage />);
      await waitFor(() => expect(screen.getByText(title)).toBeVisible());
      expect(screen.queryByRole("button", { name: "Enviar vídeo" })).not.toBeInTheDocument();
      expect(writes()).toHaveLength(0);
    },
  );
});
