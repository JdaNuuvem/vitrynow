import { Icon } from "@/shared/icons/Icon";

export function StaleWarning() {
  return (
    <div className="controlecaixa__stale" role="alert">
      <Icon name="clock" size={18} />
      <span><strong>Esse caixa está aberto há mais de 20h.</strong> Não esqueça de fechar no fim do expediente.</span>
    </div>
  );
}
