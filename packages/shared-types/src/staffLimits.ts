// ONB-EQUIPE: o que o FUNCIONÁRIO (STAFF) não consegue fazer em cada tela que ele enxerga. Sem isto ele preenche tudo,
// toca em salvar e só então descobre que "só o dono pode". Fonte única dos textos; as regras de verdade estão na API
// (`app.requireOwner`). Tela que o funcionário não abre nem para olhar fica fora do menu dele (`ownerOnly` no menu).

export const STAFF_LIMITS: Readonly<Record<string, string>> = {
  "/dashboard/mesas": "Você pode ver as mesas e fechar a conta. Criar mesas, mudar mesas e o QR é só com o dono.",
  "/dashboard/salao": "Você pode acompanhar as mesas. Mudar o mapa do salão é só com o dono.",
  "/dashboard/estoque": "Você pode lançar compras e perdas. Cadastrar ingredientes, montar receitas e fazer a contagem é só com o dono.",
  "/dashboard/pratos-3d": "Pratos 3D é só com o dono da loja. Peça para ele, se quiser um prato em 3D.",
  "/dashboard/reels": "Você pode enviar vídeos. Publicar no cardápio ou tirar do ar é só com o dono.",
  "/dashboard/entregadores": "Você pode cadastrar e editar entregadores. Apagar é só com o dono.",
  "/dashboard/conta": "Você pode ver os dados da loja. Para mudar alguma coisa aqui, peça ao dono.",
  "/dashboard/conta/aparencia": "Só o dono pode mudar a aparência do cardápio. Você pode olhar.",
  "/dashboard/conta/horarios": "Só o dono pode mudar horários e tempo de preparo. Você pode olhar.",
  "/dashboard/conta/entrega": "Só o dono pode mudar os bairros e as taxas de entrega. Você pode olhar.",
  "/dashboard/conta/dominios": "Só o dono pode mudar o endereço da loja. Você pode olhar.",
  "/dashboard/conta/whatsapp": "Só o dono pode ligar ou mudar o robô de WhatsApp. Você pode olhar.",
  "/dashboard/planos": "Só o dono pode pagar ou trocar o plano. Você pode olhar.",
  "/dashboard/primeiros-passos": "Os primeiros passos são feitos pelo dono. Você pode acompanhar.",
};

export function staffLimitFor(pathname: string | null | undefined): string | undefined {
  return pathname ? STAFF_LIMITS[pathname] : undefined;
}
