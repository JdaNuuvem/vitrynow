"use client";

import { createContext, useContext } from "react";
import { mayPauseStore } from "@meucardapio/shared-types/constants";

// Função de quem está no painel (GARCOM, COZINHA…; null = dono, sem função ou ainda carregando). O painel lê uma vez só (DashboardShell)
// e entrega por aqui. Serve para esconder o que o servidor já recusaria, nunca como permissão.
const StaffFunctionContext = createContext<string | null>(null);
export const StaffFunctionProvider = StaffFunctionContext.Provider;

export const useStaffFunction = () => useContext(StaffFunctionContext);
/** BUG-060: o garçom não pausa, fecha nem reabre a loja. */
export const useMayPauseStore = () => mayPauseStore(useStaffFunction());
