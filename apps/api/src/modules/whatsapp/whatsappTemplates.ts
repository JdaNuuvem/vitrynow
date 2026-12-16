import type { WhatsAppTemplateKind } from "@meucardapio/db";

// Personalização do robô de WhatsApp: os tipos de mensagem, o texto PADRÃO de cada um e a montagem do texto final.
// Fonte única dos textos do robô. A loja pode trocar o texto (Personalização); o que ela escreve só recebe as variáveis
// abaixo — o {motivo} do cancelamento é sempre a frase FIXA do servidor (lib/cancelMessages), nunca texto livre da equipe.

export const TEMPLATE_KINDS = [
  "GREETING",
  "ABSENCE",
  "RECEIVED",
  "CONFIRMED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "READY_FOR_PICKUP",
  "COMPLETED",
  "CANCELED",
] as const satisfies readonly WhatsAppTemplateKind[];

export const TEMPLATE_TEXT_MAX = 1000;
export const GREETING_INTERVAL_MIN = 1;
export const GREETING_INTERVAL_MAX = 7 * 24 * 60;

type TemplateInfo = { label: string; hint: string; defaultText: string; trigger: string; variables: readonly TemplateVariable[] };

export type TemplateVariable = "nome" | "loja" | "pedido" | "link_cardapio" | "link_pedido" | "motivo" | "quando_abre";

export const VARIABLE_LABELS: Record<TemplateVariable, string> = {
  nome: "Primeiro nome do cliente",
  loja: "Nome da loja",
  pedido: "Número do pedido",
  link_cardapio: "Link do cardápio",
  link_pedido: "Link para acompanhar o pedido",
  motivo: "Motivo do cancelamento",
  quando_abre: "Quando a loja volta a abrir",
};

const ORDER_VARS = ["nome", "loja", "pedido", "link_pedido", "link_cardapio"] as const;

export const TEMPLATES: Record<WhatsAppTemplateKind, TemplateInfo> = {
  GREETING: {
    label: "Saudação",
    hint: "Responde quando o cliente escreve, com a loja aberta.",
    trigger: "Seu cliente escreve",
    defaultText: "Olá! Seja bem-vindo(a) à {loja} 👋\n\nVeja nosso cardápio e faça seu pedido por aqui:\n👉 {link_cardapio}",
    variables: ["loja", "link_cardapio"],
  },
  ABSENCE: {
    label: "Ausência",
    hint: "Responde quando o cliente escreve com a loja fechada.",
    trigger: "Seu cliente escreve com a loja fechada",
    defaultText: "Olá! No momento estamos fechados. {quando_abre}\n\nSe quiser, já pode olhar o cardápio:\n👉 {link_cardapio}",
    variables: ["loja", "quando_abre", "link_cardapio"],
  },
  RECEIVED: {
    label: "Pedido recebido",
    hint: "Sai assim que o cliente faz o pedido, antes de a loja aceitar.",
    trigger: "O cliente faz um pedido",
    defaultText: "Olá, {nome}! Recebemos seu pedido {pedido} 📝\n\nAvisamos por aqui assim que a loja confirmar.\n\nAcompanhe: {link_pedido}",
    variables: ORDER_VARS,
  },
  CONFIRMED: {
    label: "Confirmação",
    hint: "Sai quando a loja aceita o pedido.",
    trigger: "A loja aceita o pedido",
    defaultText: "Olá, {nome}! Seu pedido {pedido} foi confirmado ✅\n\nPor aqui você recebe todas as atualizações.\n\nAcompanhe: {link_pedido}",
    variables: ORDER_VARS,
  },
  PREPARING: {
    label: "Em preparo",
    hint: "Sai quando o pedido começa a ser preparado.",
    trigger: "O pedido vai para o preparo",
    defaultText: "Seu pedido {pedido} está sendo preparado! 😋\n\nAcompanhe: {link_pedido}",
    variables: ORDER_VARS,
  },
  OUT_FOR_DELIVERY: {
    label: "Saiu para entrega",
    hint: "Sai quando o pedido de entrega sai com o entregador.",
    trigger: "O pedido sai para entrega",
    defaultText: "Seu pedido {pedido} saiu para entrega! 🛵\n\nAcompanhe: {link_pedido}",
    variables: ORDER_VARS,
  },
  READY_FOR_PICKUP: {
    label: "Pronto para retirada",
    hint: "Sai quando o pedido de retirada fica pronto no balcão.",
    trigger: "O pedido de retirada fica pronto",
    defaultText: "Seu pedido {pedido} está pronto para retirada! ✅\n\nAcompanhe: {link_pedido}",
    variables: ORDER_VARS,
  },
  COMPLETED: {
    label: "Finalizado",
    hint: "Sai quando o pedido é concluído.",
    trigger: "O pedido é concluído",
    defaultText: "A {loja} agradece a sua preferência! 🤝",
    variables: ORDER_VARS,
  },
  CANCELED: {
    label: "Cancelado",
    hint: "Sai quando a loja cancela o pedido. O motivo é a frase padrão do motivo escolhido.",
    trigger: "A loja cancela o pedido",
    defaultText: "✖ Seu pedido {pedido} foi cancelado.\nMotivo: {motivo}",
    variables: [...ORDER_VARS, "motivo"],
  },
};

export type TemplateValues = Partial<Record<TemplateVariable, string | null>>;

/** Primeiro nome, para {nome}. */
export function firstName(name: string | null | undefined): string {
  return (name ?? "").trim().split(/\s+/)[0] ?? "";
}

/**
 * Monta o texto final. Variável desconhecida fica como está (a loja vê o erro no exemplo). Linha cuja variável ficou
 * VAZIA (ex.: {link_pedido} de pedido sem link) some inteira; "Olá, !" vira "Olá!" quando não há nome. Sem linhas em
 * branco sobrando no começo, no fim ou repetidas.
 */
export function renderTemplate(text: string, values: TemplateValues): string {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const out: string[] = [];
  for (const line of lines) {
    let emptied = false;
    const rendered = line.replace(/\{([a-z_]+)\}/g, (match, key: string) => {
      if (!(key in VARIABLE_LABELS)) return match;
      const value = (values[key as TemplateVariable] ?? "").trim();
      if (!value) emptied = true;
      return value;
    });
    // "Acompanhe: {link_pedido}" sem link: a linha era só rótulo + a variável vazia, então sai inteira.
    if (emptied && /^[^{}]{0,24}\{[a-z_]+\}\s*$/.test(line)) continue;
    // "Olá, {nome}!" sem nome vira "Olá!".
    // trimEnd: variável vazia no fim da linha ("…fechados. {quando_abre}") não deixa espaço sobrando.
    out.push(rendered.replace(/,\s*([!?.])/g, "$1").replace(/[ \t]+([!?.])/g, "$1").trimEnd());
  }
  return out
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Valida o texto que a loja escreveu: vazio, grande demais ou variável que não existe para esse tipo. null = ok. */
export function templateProblem(kind: WhatsAppTemplateKind, text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed) return "Escreva a mensagem ou use Restaurar padrão.";
  if (trimmed.length > TEMPLATE_TEXT_MAX) return `A mensagem pode ter até ${TEMPLATE_TEXT_MAX} caracteres.`;
  const allowed = new Set<string>(TEMPLATES[kind].variables);
  for (const [, key] of trimmed.matchAll(/\{([^{}\s]+)\}/g)) {
    if (!allowed.has(key)) return `A variável {${key}} não existe nesta mensagem. Use: ${[...allowed].map((v) => `{${v}}`).join(", ")}.`;
  }
  return null;
}
