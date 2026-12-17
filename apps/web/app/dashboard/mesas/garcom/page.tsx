import { GarcomPage } from "@/features/operacao/garcom/GarcomPage";
import { ManualOrderPage } from "@/features/pedidos/novo/ManualOrderPage";

export const metadata = { title: "Modo garçom" };

// `?pedido=<id da mesa>` (ou `?pedido=escolher`): o cardápio do pedido, com a mesa escolhida, sem sair do Modo garçom. Não é página
// própria (não entra no menu nem na busca) e vale para quem só tem a área Mesas.
export default function Page({ searchParams }: { searchParams?: { pedido?: string | string[] } }) {
  const table = typeof searchParams?.pedido === "string" && searchParams.pedido ? searchParams.pedido : undefined;
  return table ? <ManualOrderPage key={table} table={table === "escolher" ? "" : table} /> : <GarcomPage />;
}
