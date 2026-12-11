"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import type { StaffArea, StaffFunction } from "@meucardapio/shared-types/constants";
import type { NewStaffInput, TeamUser } from "@/core/domain/users";
import { usePanelServices } from "@/core/services/PanelServices";
import { useFeatureUpgrade } from "@/features/planos/FeatureUpgradeContext";
import { useSecurityConfirm } from "@/features/seguranca/SecurityConfirmProvider";

const FEATURE_LOCKED_CODE = "FEATURE_LOCKED";

export function useEquipe() {
  const router = useRouter();
  const { users: usersGateway } = usePanelServices();
  const { runProtected } = useSecurityConfirm();
  const { openUpgrade } = useFeatureUpgrade();
  const [users, setUsers] = useState<TeamUser[] | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setLoadError(null);
    const result = await usersGateway.list();
    if (!result.ok) {
      if (result.status === 401) router.push("/login");
      if (result.status === 403) setForbidden(true);
      else setLoadError(result.error);
      return;
    }
    setForbidden(false);
    setUsers(result.data.users);
  }, [usersGateway, router]);

  useEffect(() => {
    reload();
  }, [reload]);

  // Devolve true se convidou, pra o formulário saber se pode limpar os campos.
  const invite = useCallback(
    async (input: NewStaffInput): Promise<boolean> => {
      setError(null);
      const result = await usersGateway.inviteStaff(input);
      if (!result.ok) {
        // Plano sem "multi_user": em vez de erro seco, oferece a assinatura.
        if (result.code === FEATURE_LOCKED_CODE) openUpgrade("multi_user");
        else setError(result.error);
        return false;
      }
      reload();
      return true;
    },
    [usersGateway, reload, openUpgrade],
  );

  // Remover usuário é ação sensível: com MFA ligado pede o código antes de repetir a chamada.
  const remove = useCallback(
    async (id: string): Promise<string | null> => {
      const result = await runProtected("delete_user", (options) => usersGateway.remove(id, options));
      if (!result.ok) return result.error;
      await reload();
      return null;
    },
    [usersGateway, reload, runProtected],
  );

  // Função e áreas de um funcionário: vale na próxima ação dele (o servidor relê a cada requisição). Devolve o erro ou null.
  const updateAccess = useCallback(
    async (id: string, access: { staffFunction: StaffFunction; areas: StaffArea[] }): Promise<string | null> => {
      const result = await usersGateway.updateAccess(id, access);
      if (!result.ok) return result.error;
      setUsers((current) => current?.map((user) => (user.id === id ? result.data.user : user)) ?? current);
      return null;
    },
    [usersGateway],
  );

  return { users, forbidden, error, loadError, reload, invite, remove, updateAccess };
}
