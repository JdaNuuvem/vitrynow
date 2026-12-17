import { render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { SuspendedStoreBanner } from "./SuspendedStoreBanner";

const plan = vi.hoisted(() => ({ value: null as unknown }));
vi.mock("./usePlanStatus", () => ({ usePlanStatus: () => plan.value }));
const status = (platformSuspended: boolean) => ({ state: "active", daysLeft: 10, subscription: { state: "active", platformSuspended } });
beforeEach(() => { plan.value = status(true); });

it("BUG-051: o funcionário é avisado em Pedidos e não recebe link de planos", () => {
  render(<SuspendedStoreBanner pathname="/dashboard/pedidos" role="STAFF" plansHref="/dashboard/planos" />);
  expect(screen.getByRole("status")).toHaveTextContent(/suspensa pela plataforma.*Avise o dono/);
  expect(screen.queryByRole("link")).not.toBeInTheDocument();
});

it("o dono vê a frase completa, com o caminho para os planos", () => {
  render(<SuspendedStoreBanner pathname="/dashboard/mesas" role="OWNER" plansHref="/dashboard/planos" />);
  expect(screen.getByRole("status")).toHaveTextContent(/Fale com o suporte/);
  expect(screen.getByRole("link", { name: /Ver planos/ })).toHaveAttribute("href", "/dashboard/planos");
});

it("não repete o aviso no Início nem aparece com a loja ativa", () => {
  const { rerender, container } = render(<SuspendedStoreBanner pathname="/dashboard" role="OWNER" plansHref="/dashboard/planos" />);
  expect(container).toBeEmptyDOMElement();
  plan.value = status(false);
  rerender(<SuspendedStoreBanner pathname="/dashboard/mesas" role="STAFF" plansHref="/dashboard/planos" />);
  expect(container).toBeEmptyDOMElement();
});
