import { prisma } from "@meucardapio/db";
import { PIX_KEY_TYPES, type PixKeyType, type StorePix } from "@meucardapio/shared-types";

// Como o Pix do cardápio funciona nesta loja:
//  - GATEWAY: conta do Mercado Pago CONECTADA; a cobrança é dinâmica e a confirmação chega sozinha (webhook).
//  - KEY: sem Mercado Pago, mas com a chave Pix cadastrada no assistente; o cliente paga um "copia e cola" estático
//    (BR Code com o valor e o código do pedido) e a EQUIPE confirma no pedido ("Pix recebido").
//  - null: o cardápio não oferece Pix.
// Mercado Pago conectado vence a chave (confirmação automática é melhor para todos).
export type StorePixMode = "GATEWAY" | "KEY" | null;
export type StorePixState = { mode: StorePixMode; key: StorePix | null };

const isPixType = (v: string | null): v is PixKeyType => v !== null && (PIX_KEY_TYPES as readonly string[]).includes(v);

export async function storePixState(where: { slug: string } | { id: string }): Promise<StorePixState | null> {
  const store = await prisma.store.findUnique({
    where,
    select: {
      pixKeyType: true, pixKey: true, pixReceiverName: true, pixCity: true,
      paymentAccounts: { where: { status: "CONNECTED", accessTokenEnc: { not: null } }, select: { id: true }, take: 1 },
    },
  });
  if (!store) return null;
  const key = store.pixKey && isPixType(store.pixKeyType) && store.pixReceiverName && store.pixCity
    ? { type: store.pixKeyType, key: store.pixKey, receiverName: store.pixReceiverName, city: store.pixCity }
    : null;
  const mode: StorePixMode = store.paymentAccounts.length > 0 ? "GATEWAY" : key ? "KEY" : null;
  return { mode, key };
}
