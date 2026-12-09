"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DELIVERY_ZONE_STATUS_LABEL, deliveryZoneStatus } from "@meucardapio/shared-types";
import type { DeliveryZone, ZoneConfig, ZoneFields, ZoneImport, ZoneList } from "@/core/gateways/DeliveryZonesGateway";
import type { HttpResult } from "@/core/http/HttpClient";
import { usePanelServices } from "@/core/services/PanelServices";
import { useCurrentRole } from "@/core/session/useCurrentRole";
import { Button, PageHeading, StateMessage, StatusBadge } from "@/shared/design/components";
import { formatCents } from "@/shared/format/money";
import { ConfirmDialog } from "@/shared/ui/ConfirmDialog";
import { ZoneEditor } from "./ZoneEditor";
import { ZoneRules } from "./ZoneRules";
import { NearbyZonesPanel } from "./NearbyZones";
import { ZONE_FILTERS, countZones, etaLabel, filterZones, groupByRegion, pauseOptions, pausedUntilLabel, placeLabel, regionsOf, type ZoneFilter } from "./zonesView";
import "./zones.css";
import { SetupHints } from "@/features/onboarding/SetupHints";

type Dialog = { kind: "edit"; zone?: DeliveryZone; copyFrom?: DeliveryZone } | { kind: "delete"; zone: DeliveryZone };
const STATUS_TONE = { ATIVO: "success", PAUSADO: "warning", INATIVO: "neutral" } as const;
const byName = (a: DeliveryZone, b: DeliveryZone) => a.name.localeCompare(b.name, "pt-BR");

export function DeliveryZonesPage() {
  const { deliveryZones } = usePanelServices();
  const editable = useCurrentRole() === "OWNER";
  const [list, setList] = useState<ZoneList | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);
  const latest = useRef(0);
  const [paste, setPaste] = useState("");
  const [preview, setPreview] = useState<ZoneImport | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<ZoneFilter>("TODOS");
  const [region, setRegion] = useState("");
  const [now, setNow] = useState(() => new Date());
  // Pausas terminam sozinhas: a situação na tela acompanha o relógio.
  useEffect(() => { const timer = window.setInterval(() => setNow(new Date()), 30_000); return () => window.clearInterval(timer); }, []);

  const reload = useCallback(async () => {
    const version = ++latest.current;
    setError(null);
    const response = await deliveryZones.list();
    if (version !== latest.current) return;
    if (response.ok) setList(response.data);
    else {
      if (response.status === 401 || response.status === 403) setList(null);
      setError(response.error);
    }
  }, [deliveryZones]);
  useEffect(() => { void reload(); return () => { latest.current += 1; }; }, [reload]);

  function open(next: Dialog | null) {
    if (locked.current) return;
    setError(null); setMessage(""); setDialog(next);
  }
  async function request<T>(action: () => Promise<HttpResult<T>>, success: (data: T) => void | Promise<void>) {
    if (locked.current || !editable) return;
    locked.current = true;
    setBusy(true); setError(null); setMessage("");
    try {
      const result = await action();
      if (result.ok) await success(result.data);
      else setError(result.error);
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  const put = (zone: DeliveryZone) => setList((last) => last && ({ ...last, zones: [...last.zones.filter((z) => z.id !== zone.id), zone].sort(byName) }));
  function save(fields: ZoneFields) {
    if (dialog?.kind !== "edit") return;
    void request(() => deliveryZones.save(fields, dialog.zone?.id), ({ zone }) => {
      put(zone); setDialog(null); setNow(new Date());
      setMessage(dialog.zone ? `${zone.name} atualizado.` : `${zone.name} adicionado.`);
    });
  }
  function patch(zone: DeliveryZone, fields: Partial<ZoneFields>, done: string) {
    void request(() => deliveryZones.save(fields as ZoneFields, zone.id), ({ zone: saved }) => { put(saved); setNow(new Date()); setMessage(done); });
  }
  function remove(zone: DeliveryZone) {
    void request(() => deliveryZones.remove(zone.id), () => {
      setList((last) => last && ({ ...last, zones: last.zones.filter((z) => z.id !== zone.id) }));
      setDialog(null); setMessage(`${zone.name} excluído. Pedidos antigos continuam com a taxa que foi cobrada.`);
    });
  }
  function configure(value: Omit<ZoneConfig, "defaultFeeCents">) {
    void request(() => deliveryZones.configure(value), ({ config }) => { setList((last) => last && ({ ...last, config })); setMessage("Regras salvas."); });
  }
  function importRows() {
    void request(() => deliveryZones.importText(paste, !preview), async (result) => {
      if (result.dryRun) { setPreview(result); return; }
      setPreview(null); setPaste(""); setMessage("Importação concluída. Confira a lista de bairros."); await reload();
    });
  }

  const zones = list?.zones ?? [];
  const counts = useMemo(() => countZones(zones, now), [zones, now]);
  const regions = useMemo(() => regionsOf(zones), [zones]);
  const visible = useMemo(() => filterZones(zones, query, filter, region, now), [zones, query, filter, region, now]);
  const groups = useMemo(() => groupByRegion(visible), [visible]);
  const filtering = Boolean(query.trim() || region || filter !== "TODOS");

  return (
    <main className="zones">
      <PageHeading title="Bairros e taxas de entrega" description="Escolha os bairros que a loja atende, quanto cobra de taxa e em quanto tempo chega."
        actions={editable && list && <Button variant="primary" disabled={busy} onClick={() => open({ kind: "edit" })}>Adicionar bairro</Button>}>
        <Link className="ds-button ds-button--quiet" href="/dashboard/conta">Voltar a Minha loja</Link>
      </PageHeading>
      <SetupHints screen="entrega" />
      {error && !dialog && <StateMessage title="Não foi possível concluir" tone="danger"
        action={<Button disabled={busy} onClick={() => void reload()}>Atualizar lista</Button>}>{error}</StateMessage>}
      {message && <StateMessage title={message} tone="success" />}
      {!list && !error && <StateMessage title="Carregando bairros" busy />}

      {list && <details className="zones-guide" open={zones.length === 0}>
        <summary>Como funciona</summary>
        <ol>
          <li><strong>Cadastre os bairros que você atende.</strong> Use “Adicionar bairro”, cole uma lista em “Importar bairros” ou deixe a gente achar os bairros em volta da loja.</li>
          <li><strong>Defina a taxa e o prazo de cada um.</strong> Ex.: Centro, R$ 5,00, chega em 20 a 30 min. Marque “Entrega grátis neste bairro” se não cobra.</li>
          <li><strong>Condições (opcional):</strong> pedido mínimo do bairro e frete grátis a partir de um valor. Ex.: grátis acima de R$ 80,00.</li>
          <li><strong>Pause ou desative quando precisar.</strong> Pausado volta sozinho no horário escolhido; desativado só volta quando você reativar.</li>
        </ol>
        <p className="zones-guide__cliente">No cardápio, o cliente escolhe o bairro e já vê a taxa, o prazo e quanto falta para o frete grátis. Bairro pausado ou desativado não aparece, e o sistema confere a taxa de novo ao fechar o pedido. Pedidos já feitos guardam a taxa cobrada, mesmo que você mude depois.</p>
      </details>}

      {editable && list && <NearbyZonesPanel startOpen={zones.length === 0} onAdded={reload} />}

      {list && <div className="zones-grid">
        <section className="zones-panel zones-list" aria-labelledby="zones-list-title">
          <div className="zones-list__head">
            <h2 id="zones-list-title">Bairros cadastrados <span>{zones.length}</span></h2>
          </div>
          {zones.length > 0 && <>
            <div className="zones-filters" role="group" aria-label="Filtrar por situação">
              {ZONE_FILTERS.map((item) => (
                <button type="button" key={item.value} aria-pressed={filter === item.value} onClick={() => setFilter(item.value)}>
                  {item.label} <span>{counts[item.value]}</span>
                </button>
              ))}
            </div>
            <div className="zones-toolbar">
              <label className="zones-search">Buscar<input type="search" value={query} placeholder="Bairro, cidade ou região" onChange={(event) => setQuery(event.target.value)} /></label>
              {regions.length > 0 && <label className="zones-region">Região<select value={region} onChange={(event) => setRegion(event.target.value)}>
                <option value="">Todas</option>
                {regions.map((item) => <option key={item} value={item}>{item}</option>)}
              </select></label>}
            </div>
          </>}
          {zones.length === 0 && <StateMessage title="Nenhum bairro cadastrado">
            {editable ? "Adicione o primeiro bairro para o cliente conseguir pedir entrega." : "O dono da loja ainda não cadastrou bairros."}
          </StateMessage>}
          {zones.length > 0 && visible.length === 0 && <StateMessage title="Nenhum bairro encontrado"
            action={filtering ? <Button onClick={() => { setQuery(""); setFilter("TODOS"); setRegion(""); }}>Limpar filtros</Button> : undefined} />}
          {groups.map((group) => (
            <div key={group.region ?? "todos"} className="zones-group">
              {group.region && <h3>{group.region} <span>{group.zones.length}</span></h3>}
              <ul>{group.zones.map((zone) => {
                const status = deliveryZoneStatus(zone, now);
                const place = placeLabel(zone);
                const eta = etaLabel(zone.etaMinMinutes, zone.etaMaxMinutes);
                return (
                  <li key={zone.id} className="zones-row" data-status={status}>
                    <div className="zones-row__main">
                      <strong>{zone.name}</strong>
                      {place && <small>{place}</small>}
                      <div className="zones-row__facts">
                        {eta && <span>Chega em {eta}</span>}
                        {zone.minOrderCents ? <span>Mínimo {formatCents(zone.minOrderCents)}</span> : null}
                        {zone.freeFromCents ? <span>Grátis acima de {formatCents(zone.freeFromCents)}</span> : null}
                        {zone.notes && <span title={zone.notes}>Tem observação</span>}
                      </div>
                    </div>
                    <div className="zones-row__status">
                      <StatusBadge tone={STATUS_TONE[status]}>{DELIVERY_ZONE_STATUS_LABEL[status]}</StatusBadge>
                      {status === "PAUSADO" && zone.pausedUntil && <small>volta {pausedUntilLabel(zone.pausedUntil)}</small>}
                    </div>
                    <b className="zones-row__fee">{zone.feeCents === 0 ? "Grátis" : formatCents(zone.feeCents)}</b>
                    {editable && <div className="zones-row__actions">
                      <button type="button" disabled={busy} onClick={() => open({ kind: "edit", zone })} aria-label={`Editar ${zone.name}`}>Editar</button>
                      <details className="zones-menu">
                        <summary aria-label={`Mais ações de ${zone.name}`}>Mais</summary>
                        <div role="menu">
                          {status === "ATIVO" && pauseOptions(now).map((option) => (
                            <button type="button" role="menuitem" key={option.label} disabled={busy}
                              onClick={(event) => { event.currentTarget.closest("details")?.removeAttribute("open"); patch(zone, { pausedUntil: option.until }, `${zone.name} pausado até ${pausedUntilLabel(option.until)}.`); }}>{option.label}</button>
                          ))}
                          {status === "PAUSADO" && <button type="button" role="menuitem" disabled={busy}
                            onClick={(event) => { event.currentTarget.closest("details")?.removeAttribute("open"); patch(zone, { pausedUntil: null }, `${zone.name} voltou a receber pedidos.`); }}>Retomar agora</button>}
                          <button type="button" role="menuitem" disabled={busy}
                            onClick={(event) => { event.currentTarget.closest("details")?.removeAttribute("open"); patch(zone, { active: !zone.active }, zone.active ? `${zone.name} desativado.` : `${zone.name} reativado.`); }}>{zone.active ? "Desativar" : "Reativar"}</button>
                          <button type="button" role="menuitem" disabled={busy}
                            onClick={(event) => { event.currentTarget.closest("details")?.removeAttribute("open"); open({ kind: "edit", copyFrom: zone }); }}>Duplicar</button>
                          <button type="button" role="menuitem" className="zones-menu__danger" disabled={busy}
                            onClick={(event) => { event.currentTarget.closest("details")?.removeAttribute("open"); open({ kind: "delete", zone }); }}>Excluir</button>
                        </div>
                      </details>
                    </div>}
                  </li>
                );
              })}</ul>
            </div>
          ))}
        </section>
        <div className="zones-side">
          <ZoneRules key={JSON.stringify(list.config)} config={list.config} editable={editable} busy={busy} onSave={configure} />
          {editable && <details className="zones-panel zones-import"><summary>Importar bairros</summary>
            <label>Um bairro por linha, no formato nome; taxa<textarea maxLength={60000} rows={4} value={paste} disabled={busy} onChange={(e) => { setPaste(e.target.value); setPreview(null); }} placeholder={"Centro; 5,00\nJardim América; 7,00"} /></label>
            <p className="zones-import__hint">Nomes repetidos ficam de fora. Depois dá para completar cidade, prazo e condições em “Editar”.</p>
            {preview && <div role="status"><p>{preview.accepted.length} bairro(s) para importar.</p>
              {preview.accepted.map((row) => <small key={row.line}>{row.name} · {formatCents(row.feeCents)}</small>)}
              {preview.errors.map((row) => <small key={row.line}>Linha {row.line} · {row.reason}</small>)}</div>}
            <button disabled={!paste.trim() || busy || preview?.accepted.length === 0} onClick={importRows}>{preview ? "Confirmar importação" : "Conferir lista"}</button>
          </details>}
        </div>
      </div>}
      {editable && dialog?.kind === "edit" && <ZoneEditor zone={dialog.zone} copyFrom={dialog.copyFrom} regions={regions} busy={busy} error={error} onClose={() => open(null)} onSave={save} />}
      {editable && dialog?.kind === "delete" && <ConfirmDialog open title={`Excluir ${dialog.zone.name}?`}
        message="O bairro sai da área de entrega e o cliente não consegue mais escolhê-lo. Pedidos já feitos não mudam. Se for algo temporário, prefira pausar ou desativar."
        confirmLabel="Excluir bairro" tone="danger" busy={busy} error={error} onCancel={() => open(null)} onConfirm={() => remove(dialog.zone)} />}
    </main>
  );
}
