// PRATO 3D: o que o painel recebe da API (routes/dish3d.ts).
export type Dish3dCredits = {
  cost: number;
  balance: number;
  /** COMPRA DE CRÉDITOS (só na lista, GET /api/dish3d): saldo máximo da loja, quanto ainda cabe e os pacotes à venda (vazio = sem venda). */
  max?: number;
  room?: number;
  packages?: CreditPackage[];
};

export type CreditPackage = { credits: number; priceCents: number };

/** Pix da compra de créditos (mesmo formato do Pix da assinatura, para a mesma janela de pagamento). */
export type CreditPurchase = { id: string; credits: number; amountCents: number; status: string; pixQrCode: string | null; pixQrCodeBase64: string | null; expiresAt: string | null };
export type CreditPurchaseStatus = { status: string; credits: number; balance: number };

export type Dish3dProductRow = {
  id: string;
  name: string;
  category: string | null;
  imageUrl: string | null;
  model3dUrl: string | null;
  published: boolean;
  /** TAMANHO REAL: largura do prato em mm (null = ainda não informada; sem ela não publica) */
  widthMm: number | null;
  heightMm: number | null;
  generating: boolean;
  lastError: string | null;
};

export type Dish3dList = { available: boolean; credits: Dish3dCredits; products: Dish3dProductRow[] };

export type Dish3dJob = { id: string; status: "RUNNING" | "SUCCEEDED" | "FAILED"; error: string | null; credits: number; photoCount: number; createdAt: string; finishedAt: string | null };

export type Dish3dDetail = { available: boolean; model: { url: string; published: boolean; widthMm: number | null; heightMm: number | null } | null; job: Dish3dJob | null; credits: Dish3dCredits };
