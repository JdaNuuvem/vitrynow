import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { HelpProvider, useHelp } from "./HelpWidget";

const api = vi.hoisted(() => ({ notices: { list: vi.fn(), markRead: vi.fn() }, feedback: {} }));
vi.mock("@/core/services/PanelServices", () => ({ usePanelServices: () => api }));

function Bell() {
  const { openHelp, unreadCount } = useHelp();
  return <button type="button" onClick={() => openHelp("avisos")}>Sino {unreadCount}</button>;
}

describe("Central de avisos", () => {
  it("marca ao expandir, navega por teclado e devolve o foco ao sino", async () => {
    api.notices.list.mockResolvedValue({ ok: true, data: { notices: [
      { id: "1", title: "Novo cardápio", body: "Confira as mudanças", imageUrl: null, publishedAt: "2026-01-01T12:00:00Z", read: false },
    ] } });
    api.notices.markRead.mockResolvedValue({ ok: true });
    render(<HelpProvider><Bell /></HelpProvider>);
    const bell = await screen.findByRole("button", { name: "Sino 1" });
    bell.focus();
    fireEvent.click(bell);
    fireEvent.click(screen.getByRole("button", { name: /Novo cardápio/ }));
    expect(api.notices.markRead).toHaveBeenCalledWith("1");
    expect(screen.getByText("Confira as mudanças")).toBeInTheDocument();
    expect(bell).toHaveTextContent("Sino 0");
    fireEvent.keyDown(screen.getByRole("tab", { name: "Avisos" }), { key: "ArrowRight" });
    expect(screen.getByRole("tab", { name: "Suporte" })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(bell).toHaveFocus();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
