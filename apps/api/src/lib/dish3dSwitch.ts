import { DISH3D_ENABLED, errorMessages } from "@meucardapio/shared-types";
import type { FastifyRequest } from "fastify";
import { CodedError } from "../shared/errors";

// PRATO 3D em stand-by (decisão do dono, 18/12/2026): a chave é DISH3D_ENABLED (shared-types), a mesma que o web lê.
// Desligada: rotas do 3D 503, cardápio sem modelo, planos/guia/checklist sem o recurso. Nada é apagado do banco.
// Os testes do 3D religam só no processo deles (setDish3dEnabledForTests), sem mexer na constante.
let forced: boolean | undefined;

export const dish3dEnabled = (): boolean => forced ?? DISH3D_ENABLED;

export function setDish3dEnabledForTests(value: boolean | undefined): void {
  forced = value;
}

/** preHandler das rotas do 3D: com a chave desligada, 503 DISH3D_UNAVAILABLE (o mesmo de "sem provedor"). */
export async function requireDish3dEnabled(_request: FastifyRequest): Promise<void> {
  if (!dish3dEnabled()) throw new CodedError(503, "DISH3D_UNAVAILABLE", errorMessages.DISH3D_UNAVAILABLE.message);
}
