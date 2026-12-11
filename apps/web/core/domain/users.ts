import type { PanelRole, StaffArea, StaffFunction } from "@meucardapio/shared-types/constants";
export type TeamUser = {
  id: string;
  email: string;
  role: PanelRole;
  createdAt: string;
  displayName?: string | null;
  /** Só funcionário (EQUIPE-FUNCOES): função e áreas que ele usa. O dono vem com nulo e lista vazia. */
  staffFunction?: StaffFunction | null;
  staffAreas?: StaffArea[];
};
export type NewStaffInput = { email: string; password: string; displayName: string | null; staffFunction: StaffFunction; areas: StaffArea[] };
