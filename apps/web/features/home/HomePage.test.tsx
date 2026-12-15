import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { storeMenuPath } from "@meucardapio/shared-types";
import { HomePage } from "./HomePage";

afterEach(() => { vi.unstubAllEnvs(); });

describe("Entrada da Vitry", () => {
  it("leva ao painel e ao cadastro e não exibe a demonstração em produção", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_LOCAL_RAMENKU", "1");
    render(<HomePage />);
    expect(screen.getByRole("link", { name: "Entrar no painel" })).toHaveAttribute("href", "/login");
    expect(screen.getByRole("link", { name: "Criar minha loja" })).toHaveAttribute("href", "/cadastro");
    expect(screen.queryByRole("link", { name: /demonstração/ })).toBeNull();
  });

  it("mantém o link do cardápio de exemplo no modo local", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("NEXT_PUBLIC_LOCAL_RAMENKU", "1");
    render(<HomePage />);
    expect(screen.getByRole("link", { name: /demonstração/ })).toHaveAttribute("href", storeMenuPath("ramenku"));
  });
});
