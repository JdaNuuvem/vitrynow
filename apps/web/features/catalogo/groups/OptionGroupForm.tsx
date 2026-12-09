import { useId, useRef, useState } from "react";
import type { GroupChange, OptionGroup, OptionGroupInput } from "@/core/domain/optionGroups";
import type { HttpResult } from "@/core/http/HttpClient";
import { digitsToCents, formatCents, maskMoneyInput } from "@/shared/format/money";
import { Modal } from "@/shared/ui/Modal";
import { MoneyInput } from "@/shared/ui/MoneyInput";
import { customerRule } from "./groupRules";

// Formulário do grupo de opções. O que vai para a API (payload e validações) é o mesmo de antes; mudou a forma de pedir:
// o tipo em dois cartões explicados, dicas nos limites, opções reordenáveis e uma prévia de como o cliente vê.
// `duplicate`: abre com os dados de `initial`, mas cria um grupo NOVO (sem ids).

type Link = { productId?: string | null; priceSource?: "OWN" | "INHERIT" };
/** Vínculo da opção com um produto Adicional. Volta igual ao salvar (antes, salvar o grupo desligava o adicional da opção). */
export function linkOf(option: Link): Link {
  return option.productId ? { productId: option.productId, ...(option.priceSource ? { priceSource: option.priceSource } : {}) } : {};
}

const TYPES: { mode: OptionGroupInput["priceMode"]; title: string; text: string; example: string }[] = [
  { mode: "SUM", title: "Complementos", text: "Somam ao preço do produto. Podem ser obrigatórios ou não.", example: "Ex.: borda, adicionais, ponto da carne" },
  { mode: "BASE", title: "Variação de preço", text: "O cliente escolhe 1 e o preço da escolha vira o preço do produto.", example: "Ex.: tamanho P, M, G" },
];

export function OptionGroupForm({ initial, duplicate = false, save, onSaved, onClose }: {
  initial?: OptionGroup;
  duplicate?: boolean;
  save: (input: OptionGroupInput, id?: string) => Promise<HttpResult<GroupChange>>;
  onSaved: (result: GroupChange) => void;
  onClose: () => void;
}) {
  const title = useId();
  const editing = !!initial && !duplicate;
  const [name, setName] = useState(initial ? (duplicate ? `${initial.name} (cópia)` : initial.name) : "");
  const [help, setHelp] = useState(initial?.helpText ?? "");
  const [mode, setMode] = useState<OptionGroupInput["priceMode"]>(initial?.priceMode ?? "SUM");
  const [min, setMin] = useState(String(initial?.minSelect ?? 0));
  const [max, setMax] = useState(initial?.maxSelect === null ? "" : String(initial?.maxSelect ?? 1));
  const [per, setPer] = useState(String(initial?.maxPerOption ?? 1));
  const [options, setOptions] = useState(() => (initial?.options ?? []).map((option, key) => ({
    id: duplicate ? undefined : option.id as string | undefined,
    key,
    name: option.name,
    price: maskMoneyInput(String(option.priceCents)),
    active: option.active,
    link: linkOf(option),
  })));
  const nextKey = useRef(options.length);
  const inFlight = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit() {
    if (inFlight.current) return;
    const payload: OptionGroupInput = {
      name: name.trim(), helpText: help.trim() || null,
      minSelect: mode === "BASE" ? 1 : Number(min), maxSelect: mode === "BASE" ? 1 : max === "" ? null : Number(max),
      maxPerOption: mode === "BASE" ? 1 : Number(per), priceMode: mode,
      options: options.map((option) => ({ ...(option.id ? { id: option.id } : {}), ...option.link, name: option.name.trim(),
        priceCents: digitsToCents(option.price), active: option.active })),
    };
    if (!payload.name || payload.options.some((option) => !option.name)) return setError("Informe o nome do grupo e de todas as opções.");
    if (payload.options.some((option) => option.priceCents > 100_000_000)) return setError("Cada opção aceita até R$ 1.000.000,00.");
    if (payload.maxSelect !== null && payload.maxSelect < payload.minSelect) return setError("O máximo precisa ser igual ou maior que o mínimo.");
    inFlight.current = true;
    setSaving(true);
    setError(null);
    try {
      const result = await save(payload, editing ? initial?.id : undefined);
      if (!result.ok) setError(result.error);
      else onSaved(result.data);
    } catch {
      setError("Não foi possível salvar o grupo. Confira a conexão e tente novamente.");
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  const update = (key: number, patch: Partial<(typeof options)[number]>) =>
    setOptions((current) => current.map((item) => item.key === key ? { ...item, ...patch } : item));
  const move = (index: number, delta: number) => setOptions((current) => {
    const next = [...current];
    const [item] = next.splice(index, 1);
    next.splice(index + delta, 0, item);
    return next;
  });
  const addOption = () => {
    const key = nextKey.current++;
    setOptions((current) => [...current, { key, id: undefined, name: "", price: "", active: true, link: {} }]);
  };

  // prévia: as mesmas regras do grupo, escritas como o cliente lê
  const previewRule = customerRule({ priceMode: mode, minSelect: mode === "BASE" ? 1 : Number(min) || 0, maxSelect: mode === "BASE" ? 1 : max === "" ? null : Number(max) || null, maxPerOption: Number(per) || 1 });
  const visible = options.filter((option) => option.active);
  const single = mode === "BASE" || max === "1";

  return (
    <Modal open onClose={() => { if (!inFlight.current) onClose(); }} labelledBy={title} width={880} sheetOnMobile>
      <form className="catalogo-form opcoes-form" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
        <h2 id={title}>{editing ? "Editar opção de produto" : duplicate ? "Duplicar opção de produto" : "Nova opção de produto"}</h2>
        <div className="opcoes-form__layout">
          <fieldset className="catalogo-form__fields" disabled={saving}>
            <label className="catalogo-field">Nome do grupo<input required maxLength={150} value={name} placeholder="Ex.: Ponto da carne" onChange={(event) => setName(event.target.value)} />
              <small className="opcoes-form__hint">É o título que o cliente vê acima das opções.</small></label>

            <fieldset className="opcoes-form__types">
              <legend>Que tipo de escolha é?</legend>
              {TYPES.map((type) => (
                <label key={type.mode} className="opcoes-form__type" data-selected={mode === type.mode || undefined}>
                  <input type="radio" name="priceMode" value={type.mode} checked={mode === type.mode} onChange={() => setMode(type.mode)} />
                  <strong>{type.title}</strong>
                  <span>{type.text}</span>
                  <small>{type.example}</small>
                </label>
              ))}
            </fieldset>

            {mode === "BASE" ? <p className="opcoes-form__note">O cliente escolhe <strong>uma</strong> variação (obrigatório). O preço dela vira o preço do produto, então coloque o preço cheio de cada variação.</p> : (
              <div className="catalogo-group__limits">
                <label className="catalogo-field">Mínimo de escolhas<input type="number" required min={0} max={100} value={min} onChange={(e) => setMin(e.target.value)} />
                  <small className="opcoes-form__hint">0 = opcional. 1 ou mais = obrigatório.</small></label>
                <label className="catalogo-field">Máximo de escolhas<input type="number" min={1} max={100} placeholder="Sem limite" value={max} onChange={(e) => setMax(e.target.value)} />
                  <small className="opcoes-form__hint">Vazio = sem limite.</small></label>
                <label className="catalogo-field">Máximo por opção<input type="number" required min={1} max={99} value={per} onChange={(e) => setPer(e.target.value)} />
                  <small className="opcoes-form__hint">Quantas vezes pode repetir a mesma (ex.: 2x bacon).</small></label>
              </div>
            )}

            <label className="catalogo-field">Orientação para o cliente (opcional)<textarea rows={2} maxLength={300} placeholder="Ex.: Escolha como prefere a sua carne."
              value={help} onChange={(event) => setHelp(event.target.value)} /></label>

            <fieldset className="catalogo-group__options">
              <legend>Opções do grupo ({options.length})</legend>
              {options.length === 0 && <p className="opcoes-form__hint">Nenhuma opção ainda. Toque em “Adicionar opção” para cada escolha. Ex.: Mal passada, Ao ponto, Bem passada.</p>}
              {options.map((option, index) => (
                <div key={option.key} className="catalogo-group__option opcoes-form__option" data-off={!option.active || undefined}>
                  <div className="opcoes-form__order">
                    <button type="button" className="catalogo__btn" aria-label={`Subir opção ${index + 1}`} disabled={index === 0} onClick={() => move(index, -1)}>↑</button>
                    <button type="button" className="catalogo__btn" aria-label={`Descer opção ${index + 1}`} disabled={index === options.length - 1} onClick={() => move(index, 1)}>↓</button>
                  </div>
                  <label className="catalogo-field">Nome da opção {index + 1}
                    <input required maxLength={150} value={option.name} onChange={(event) => update(option.key, { name: event.target.value })} />
                  </label>
                  <label className="catalogo-field">{mode === "BASE" ? "Preço do produto" : "Valor a mais"}
                    <MoneyInput name={`option-price-${option.key}`} value={option.price} onChange={(price) => update(option.key, { price })} />
                  </label>
                  <label className="catalogo-check"><input type="checkbox" checked={option.active} onChange={(event) => update(option.key, { active: event.target.checked })} /> Disponível</label>
                  <button type="button" className="catalogo__btn catalogo__btn--danger" aria-label={`Remover opção ${index + 1}`}
                    onClick={() => setOptions((current) => current.filter((item) => item.key !== option.key))}>Remover</button>
                </div>
              ))}
              <button type="button" className="catalogo__btn opcoes-form__add" disabled={options.length >= 30} onClick={addOption}>+ Adicionar opção</button>
              {mode === "SUM" && <small className="opcoes-form__hint">Deixe R$ 0,00 nas opções que não cobram a mais. Desmarque “Disponível” para esconder uma opção sem apagar.</small>}
            </fieldset>
          </fieldset>

          <aside className="opcoes-form__preview" aria-label="Prévia: como o cliente vê">
            <span className="opcoes-form__preview-label">Como o cliente vê</span>
            <div className="opcoes-form__phone">
              <div className="opcoes-form__phone-head">
                <strong>{name.trim() || "Nome do grupo"}</strong>
                <span data-required={mode === "BASE" || Number(min) > 0 || undefined}>{previewRule}</span>
              </div>
              {help.trim() && <p>{help.trim()}</p>}
              <ul>
                {visible.length === 0 && <li className="opcoes-form__phone-empty">As opções aparecem aqui.</li>}
                {visible.map((option) => {
                  const cents = digitsToCents(option.price);
                  return (
                    <li key={option.key}>
                      <span className={single ? "opcoes-form__radio" : "opcoes-form__box"} aria-hidden="true" />
                      <span>{option.name.trim() || "Opção sem nome"}</span>
                      <small>{mode === "BASE" ? formatCents(cents) : cents > 0 ? `+ ${formatCents(cents)}` : ""}</small>
                    </li>
                  );
                })}
              </ul>
            </div>
            {options.length > visible.length && <small className="opcoes-form__hint">Opções indisponíveis não aparecem para o cliente.</small>}
          </aside>
        </div>
        {error && <p className="catalogo__error" role="alert">{error}</p>}
        <div className="catalogo-form__actions">
          <button className="catalogo__btn" type="button" disabled={saving} onClick={onClose}>Cancelar</button>
          <button className="catalogo__btn catalogo__btn--primary" type="submit" disabled={saving}>{saving ? "Salvando…" : editing ? "Salvar alterações" : "Criar grupo"}</button>
        </div>
      </form>
    </Modal>
  );
}
