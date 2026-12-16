import { ManualOrderPage } from "@/features/pedidos/novo/ManualOrderPage";

// P6 (auditoria de exceções): `?acrescentar=<id do pedido>` abre a mesma tela no modo "Acrescentar ao pedido" (não é página
// própria: sem o pedido ela não faz sentido, então não entra no menu nem na busca).
export default function Page({ searchParams }: { searchParams?: { acrescentar?: string | string[] } }) {
  const addTo = typeof searchParams?.acrescentar === "string" && searchParams.acrescentar ? searchParams.acrescentar : undefined;
  return addTo ? <ManualOrderPage key={addTo} addTo={addTo} /> : <ManualOrderPage />;
}
