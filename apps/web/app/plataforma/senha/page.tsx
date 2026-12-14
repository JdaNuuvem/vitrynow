import { PlatformSetPassword } from "@/features/plataforma/equipe/PlatformSetPassword";

// Pública (fora do (interno)): quem chega pelo link do convite ou de senha nova ainda não tem sessão.
export default function PlatformSetPasswordRoute() {
  return <PlatformSetPassword />;
}
