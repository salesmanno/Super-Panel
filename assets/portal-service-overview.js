/* Samlet «Se på»-oversikt: Totalt · Nytt (Mottak) · Kommende + Alle tjenester */
(() => {
    'use strict';

    const MODULE_LABELS = {
        rental: 'Utleie',
        membership: 'Medlemskap',
        events: 'Arrangementer',
        reservations: 'Timebestilling',
        reservation: 'Timebestilling',
        sales: 'Salg',
    };
    const KIND_LABELS = {
        event_registration: 'Arrangementspåmelding',
        event_ticket: 'Billett',
        rental_request: 'Leieforespørsel',
        rental_contract: 'Leieavtale',
        membership: 'Nytt medlemskap',
        membership_renewal: 'Medlemsfornyelse',
        service_booking: 'Timebestilling',
        sales_order: 'Salgsordre',
    };
    const PAY_LABELS = {
        paid: 'Betalt',
        completed: 'Betalt',
        betalt: 'Betalt',
        pending: 'Venter betaling',
        unpaid: 'Ikke betalt',
    };
    const STATUS_LABELS = {
        pending: 'Venter godkjenning',
        waiting: 'Venter',
        approved: 'Godkjent',
        confirmed: 'Bekreftet',
        active: 'Aktiv',
        completed: 'Fullført',
        paid: 'Betalt',
    };
    const MONTHS_NO = ['jan', 'feb', 'mar', 'apr', 'mai', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'des'];

    const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));

    const money = (v) => {
        const n = Number(v || 0);
        return `${Math.round(n).toLocaleString('nb-NO')} kr`;
    };

    const fmtDate = (iso) => {
        if (!iso) return 'Ingen registrert';
        const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
        if (!m) return String(iso);
        return `${m[3]}.${m[2]}.${m[1]}`;
    };

    const fmtDateTime = (iso) => {
        if (!iso) return 'Ingen registrert';
        const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/);
        if (!m) return String(iso);
        return m[4] ? `${m[3]}.${m[2]}.${m[1]} kl. ${m[4]}:${m[5]}` : `${m[3]}.${m[2]}.${m[1]}`;
    };

    const fmtTime = (t) => {
        const m = String(t || '').match(/^(\d{2}):(\d{2})/);
        return m ? `${m[1]}:${m[2]}` : '';
    };

    const fmtMonthLabel = (ym) => {
        const m = String(ym || '').match(/^(\d{4})-(\d{2})$/);
        if (!m) return ym || '';
        const idx = parseInt(m[2], 10) - 1;
        return MONTHS_NO[idx] ? `${MONTHS_NO[idx]} ${m[1].slice(2)}` : ym;
    };

    async function apiJson(url, body = null) {
        const opts = body
            ? { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
            : { credentials: 'same-origin', cache: 'no-store' };
        const res = await fetch(url, opts);
        let data;
        try { data = await res.json(); } catch { data = null; }
        if (!res.ok || !data || data.success === false) {
            throw new Error(data?.message || 'Kunne ikke hente data. Prøv igjen.');
        }
        return data;
    }

    function normalizeModule(mod) {
        const m = String(mod || '').toLowerCase();
        if (m === 'reservation' || m === 'services') return 'reservations';
        return m;
    }

    function noticeModuleKey(mod) {
        const m = normalizeModule(mod);
        return m === 'reservations' ? 'reservation' : m;
    }

    /** Build an accessible, zero-PII monthly calendar heatmap grouped into 4 weekly blocks per month. */
    function renderCalendarHeatmap(mapObj, startIso, endIso, emptyLabel, noun) {
        const counts = mapObj && typeof mapObj === 'object' ? mapObj : {};
        const start = new Date(`${startIso}T12:00:00`);
        const end = new Date(`${endIso}T12:00:00`);
        if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) {
            return `<p class="pso-card-note">${esc(emptyLabel)}</p>`;
        }

        // Ensure end covers every key present in counts so no member expiry is ever silently dropped
        let effectiveEnd = end;
        for (const iso of Object.keys(counts)) {
            if (!Number(counts[iso] || 0)) continue;
            const d = new Date(`${iso}T12:00:00`);
            if (!Number.isNaN(d.getTime()) && d > effectiveEnd) effectiveEnd = d;
        }

        // Build list of months covered by [start..effectiveEnd], each split into 4 week blocks (1-7, 8-14, 15-21, 22-end)
        const months = [];
        let cursorY = start.getFullYear();
        let cursorM = start.getMonth();
        const endY = effectiveEnd.getFullYear();
        const endM = effectiveEnd.getMonth();
        let guard = 0;
        while ((cursorY < endY || (cursorY === endY && cursorM <= endM)) && guard < 36) {
            const daysInMonth = new Date(cursorY, cursorM + 1, 0).getDate();
            const ym = `${cursorY}-${String(cursorM + 1).padStart(2, '0')}`;
            months.push({
                year: cursorY,
                month: cursorM,
                ym,
                label: `${MONTHS_NO[cursorM]} ${String(cursorY).slice(2)}`,
                fullLabel: `${MONTHS_NO[cursorM]} ${cursorY}`,
                daysInMonth,
                weeks: [0, 0, 0, 0],
            });
            cursorM++;
            if (cursorM > 11) { cursorM = 0; cursorY++; }
            guard++;
        }

        const monthIndex = new Map(months.map((m) => [m.ym, m]));
        let totalHits = 0;
        for (const [iso, rawVal] of Object.entries(counts)) {
            const val = Number(rawVal || 0);
            if (!val) continue;
            const m = String(iso).match(/^(\d{4}-\d{2})-(\d{2})$/);
            if (!m) continue;
            const bucket = monthIndex.get(m[1]);
            if (!bucket) continue;
            const day = parseInt(m[2], 10);
            const wk = day <= 7 ? 0 : day <= 14 ? 1 : day <= 21 ? 2 : 3;
            bucket.weeks[wk] += val;
            totalHits += val;
        }

        const maxWeek = Math.max(0, ...months.flatMap((m) => m.weeks));
        const weekRanges = (daysInMonth) => ['01.–07.', '08.–14.', '15.–21.', `22.–${daysInMonth}.`];

        const monthCards = months.map((m) => {
            const mTotal = m.weeks.reduce((a, b) => a + b, 0);
            const ranges = weekRanges(m.daysInMonth);
            const cellsHtml = m.weeks.map((c, idx) => {
                let level = 0;
                if (c > 0 && maxWeek > 0) {
                    const ratio = c / maxWeek;
                    level = ratio <= 0.25 ? 1 : ratio <= 0.5 ? 2 : ratio <= 0.75 ? 3 : 4;
                }
                const info = `${m.fullLabel} · Uke ${idx + 1} (${ranges[idx]}): ${c} ${noun}`;
                return `<button type="button" class="pso-hm-cell" data-level="${level}" data-hm-info="${esc(info)}" title="${esc(info)}" aria-label="${esc(info)}">${c > 0 ? esc(c) : ''}</button>`;
            }).join('');

            return `<div class="pso-hm-month">
                <div class="pso-hm-month-head">
                    <span>${esc(m.label)}</span>
                    ${mTotal > 0 ? `<span class="pso-hm-month-total">${esc(mTotal)}</span>` : ''}
                </div>
                <div class="pso-hm-weeks" role="group" aria-label="${esc(m.fullLabel)}">${cellsHtml}</div>
            </div>`;
        }).join('');

        const defaultInfo = totalHits > 0
            ? `${totalHits} ${noun} fordelt per uke (4 uker/mnd). Trykk på en rute for detaljer.`
            : emptyLabel;

        return `
            <div class="pso-heatmap-wrap" data-pso-heatmap>
                <div class="pso-hm-months-grid" role="group" aria-label="Kalender-heatmap for ${esc(noun)}">${monthCards}</div>
                <div class="pso-heatmap-foot">
                    <span data-hm-readout>${esc(defaultInfo)}</span>
                    <span class="pso-hm-scale" aria-hidden="true">
                        Færre
                        <span style="background:#e6eef5"></span>
                        <span style="background:#c5eadb"></span>
                        <span style="background:#6ec4a2"></span>
                        <span style="background:#1f8a5b"></span>
                        <span style="background:#0f5132"></span>
                        Flere
                    </span>
                </div>
            </div>`;
    }

    function renderStackedBar(segments) {
        const total = segments.reduce((sum, s) => sum + Math.max(0, Number(s.value || 0)), 0);
        const trackHtml = total > 0
            ? segments.map((s) => {
                const val = Math.max(0, Number(s.value || 0));
                if (!val) return '';
                const pct = (val / total) * 100;
                return `<span class="pso-bar-seg ${s.cls}" style="width:${pct.toFixed(2)}%" title="${esc(s.label)}: ${esc(s.display ?? val)}"></span>`;
            }).join('')
            : '<span class="pso-bar-seg pso-seg-muted" style="width:100%"></span>';

        const legendHtml = segments.map((s) => `
            <span class="pso-legend-item">
                <span class="pso-dot ${s.cls}" aria-hidden="true"></span>
                <span>${esc(s.label)}: <strong>${esc(s.display ?? s.value)}</strong></span>
            </span>`).join('');

        return `<div class="pso-bar-track" role="img" aria-label="${esc(segments.map((s) => `${s.label} ${s.display ?? s.value}`).join(', '))}">${trackHtml}</div>
                <div class="pso-legend">${legendHtml}</div>`;
    }

    function renderColumnChart(bars, isMoney = false) {
        if (!Array.isArray(bars) || !bars.length) {
            return '<p class="pso-card-note">Ingen registrert periodehistorikk ennå.</p>';
        }
        const maxVal = Math.max(1, ...bars.map((b) => Number(b.value || 0)));
        return `<div class="pso-col-chart">${bars.map((b) => {
            const val = Number(b.value || 0);
            const h = Math.max(6, Math.round((val / maxVal) * 86));
            return `<div class="pso-col-wrap">
                <span class="pso-col-val">${esc(isMoney ? money(val) : String(val))}</span>
                <div class="pso-col-bar" style="height:${h}px"></div>
                <span class="pso-col-label">${esc(fmtMonthLabel(b.label))}</span>
            </div>`;
        }).join('')}</div>`;
    }

    function renderTotalt(overview) {
        const mod = overview.module;
        const t = overview.tot || {};

        if (mod === 'rental') {
            return `
                <div class="pso-kpis">
                    <div class="pso-kpi is-accent">
                        <span class="pso-kpi-label">Reserverte dager</span>
                        <span class="pso-kpi-val">${esc(t.reserved_days)}</span>
                        <span class="pso-kpi-sub">${esc(fmtDate(t.period_start))} – ${esc(fmtDate(t.period_end))}</span>
                    </div>
                    <div class="pso-kpi">
                        <span class="pso-kpi-label">Planlagt inntekt (ubetalte)</span>
                        <span class="pso-kpi-val">${esc(money(t.unpaid_approved_income))}</span>
                        <span class="pso-kpi-sub">${esc(t.unpaid_approved_count)} godkjente ubetalte utleier</span>
                    </div>
                    <div class="pso-kpi ${t.pending_request_count > 0 ? 'is-warn' : ''}">
                        <span class="pso-kpi-label">Ventende forespørsler</span>
                        <span class="pso-kpi-val">${esc(t.pending_request_count)}</span>
                        <span class="pso-kpi-sub">${esc(money(t.pending_request_income))} i ubetalte forespørsler</span>
                    </div>
                    <div class="pso-kpi">
                        <span class="pso-kpi-label">Utnyttelse i perioden</span>
                        <span class="pso-kpi-val">${esc(t.utilization_pct)} %</span>
                        <span class="pso-kpi-sub">${esc(t.free_days)} ledige av ${esc(t.period_days)} dager</span>
                    </div>
                </div>
                <section class="pso-card">
                    <div class="pso-card-head">
                        <h3 class="pso-card-title">Utleiedager og utnyttelse</h3>
                        <span class="pso-card-note">${esc(fmtDate(t.period_start))} til ${esc(fmtDate(t.period_end))}</span>
                    </div>
                    ${renderStackedBar([
                        { label: 'Reserverte dager', value: t.reserved_days, cls: 'pso-seg-teal' },
                        { label: 'Sperrede dager', value: t.unavailable_days, cls: 'pso-seg-amber' },
                        { label: 'Ledige dager', value: t.free_days, cls: 'pso-seg-muted' },
                    ])}
                </section>
                <section class="pso-card">
                    <div class="pso-card-head">
                        <h3 class="pso-card-title">Planlagt ubetalt inntekt</h3>
                        <span class="pso-card-note">Kun ubetalte utleier (betalte holdes utenfor)</span>
                    </div>
                    ${renderStackedBar([
                        { label: 'Godkjente ubetalte', value: t.unpaid_approved_income, display: money(t.unpaid_approved_income), cls: 'pso-seg-primary' },
                        { label: 'Ventende forespørsler', value: t.pending_request_income, display: money(t.pending_request_income), cls: 'pso-seg-amber' },
                    ])}
                </section>
                <section class="pso-card">
                    <div class="pso-card-head">
                        <h3 class="pso-card-title">Viktige utleiedager</h3>
                    </div>
                    <div class="pso-milestones">
                        <div class="pso-milestone"><small>Første utleiedag</small><strong>${esc(fmtDate(t.first_rental_day))}</strong></div>
                        <div class="pso-milestone is-next"><small>Neste utleiedag</small><strong>${esc(fmtDate(t.next_rental_day))}</strong></div>
                        <div class="pso-milestone"><small>Siste utleiedag</small><strong>${esc(fmtDate(t.last_rental_day))}</strong></div>
                    </div>
                </section>`;
        }

        if (mod === 'membership') {
            const stableActive = Math.max(0, Number(t.active_members || 0) - Number(t.expiring_soon_30 || 0));
            return `
                <div class="pso-kpis">
                    <div class="pso-kpi is-accent">
                        <span class="pso-kpi-label">Aktive medlemmer</span>
                        <span class="pso-kpi-val">${esc(t.active_members)}</span>
                        <span class="pso-kpi-sub">${esc(t.new_this_year)} nye i ${esc(t.current_year)}</span>
                    </div>
                    <div class="pso-kpi">
                        <span class="pso-kpi-label">Fornyelser totalt</span>
                        <span class="pso-kpi-val">${esc(t.total_renewals)}</span>
                        <span class="pso-kpi-sub">${esc(t.unique_renewed_members)} unike medlemmer fornyet</span>
                    </div>
                    <div class="pso-kpi ${t.expiring_soon_30 > 0 ? 'is-warn' : ''}">
                        <span class="pso-kpi-label">Utløper innen 30 dager</span>
                        <span class="pso-kpi-val">${esc(t.expiring_soon_30)}</span>
                        <span class="pso-kpi-sub">${esc(t.expired_members)} utløpte</span>
                    </div>
                    <div class="pso-kpi">
                        <span class="pso-kpi-label">Siste påmelding</span>
                        <span class="pso-kpi-val" style="font-size:16px;padding-top:4px">${esc(fmtDate(t.latest_signup_at))}</span>
                        <span class="pso-kpi-sub">Siste fornyelse: ${esc(fmtDate(t.latest_renewal_at))}</span>
                    </div>
                </div>
                <section class="pso-card">
                    <div class="pso-card-head">
                        <h3 class="pso-card-title">Medlemsfordeling</h3>
                        <span class="pso-card-note">Aggregert status uten persondata</span>
                    </div>
                    ${renderStackedBar([
                        { label: 'Aktive (>30 d)', value: stableActive, cls: 'pso-seg-green' },
                        { label: 'Utløper snart (≤30 d)', value: t.expiring_soon_30, cls: 'pso-seg-amber' },
                        { label: 'Utløpte', value: t.expired_members, cls: 'pso-seg-rose' },
                    ])}
                </section>
                <section class="pso-card">
                    <div class="pso-card-head">
                        <h3 class="pso-card-title">Kalender-heatmap · kommende fornyelser</h3>
                        <span class="pso-card-note">Alle ${esc(t.active_members)} aktive medlemmer · 4 uker per måned</span>
                    </div>
                    ${renderCalendarHeatmap(overview.upcoming?.upcoming_heatmap, overview.upcoming?.heatmap_start, overview.upcoming?.heatmap_end, 'Ingen aktive medlemmer med registrert utløpsdato.', 'kommende fornyelser')}
                </section>`;
        }

        if (mod === 'events') {
            const remPaid = Math.max(0, Number(t.projected_income || 0) - Number(t.paid_income || 0));
            return `
                <div class="pso-kpis">
                    <div class="pso-kpi is-accent">
                        <span class="pso-kpi-label">Påmeldte</span>
                        <span class="pso-kpi-val">${esc(t.registered_count)}${t.capacity ? ` / ${esc(t.capacity)}` : ''}</span>
                        <span class="pso-kpi-sub">${t.fill_pct != null ? `${esc(t.fill_pct)} % fylt` : 'Ubegrenset kapasitet'}</span>
                    </div>
                    <div class="pso-kpi">
                        <span class="pso-kpi-label">Innsjekket</span>
                        <span class="pso-kpi-val">${esc(t.checked_in_count)}</span>
                        <span class="pso-kpi-sub">${esc(t.pending_count)} venter godkjenning</span>
                    </div>
                    <div class="pso-kpi">
                        <span class="pso-kpi-label">Innbetalt inntekt</span>
                        <span class="pso-kpi-val">${esc(money(t.paid_income))}</span>
                        <span class="pso-kpi-sub">Prosjektert total: ${esc(money(t.projected_income))}</span>
                    </div>
                    <div class="pso-kpi">
                        <span class="pso-kpi-label">Siste påmelding</span>
                        <span class="pso-kpi-val" style="font-size:16px;padding-top:4px">${esc(fmtDate(t.latest_signup_at))}</span>
                        <span class="pso-kpi-sub">${t.is_active ? 'Aktivt arrangement' : 'Skjult / avsluttet'}</span>
                    </div>
                </div>
                ${t.capacity ? `<section class="pso-card">
                    <div class="pso-card-head"><h3 class="pso-card-title">Fyllingsgrad</h3></div>
                    ${renderStackedBar([
                        { label: 'Påmeldte', value: t.registered_count, cls: 'pso-seg-teal' },
                        { label: 'Ledige plasser', value: Math.max(0, t.capacity - t.registered_count), cls: 'pso-seg-muted' },
                    ])}
                </section>` : ''}
                <section class="pso-card">
                    <div class="pso-card-head"><h3 class="pso-card-title">Inntektsbilde</h3><span class="pso-card-note">Uten kansellerte og testtransaksjoner</span></div>
                    ${renderStackedBar([
                        { label: 'Betalt', value: t.paid_income, display: money(t.paid_income), cls: 'pso-seg-green' },
                        { label: 'Ventende prosjektert', value: remPaid, display: money(remPaid), cls: 'pso-seg-amber' },
                    ])}
                </section>`;
        }

        if (mod === 'reservations') {
            return `
                <div class="pso-kpis">
                    <div class="pso-kpi is-accent"><span class="pso-kpi-label">Totalt bestillinger</span><span class="pso-kpi-val">${esc(t.total_bookings)}</span></div>
                    <div class="pso-kpi"><span class="pso-kpi-label">Bekreftet / fullført</span><span class="pso-kpi-val">${esc(t.confirmed_count + t.completed_count)}</span></div>
                    <div class="pso-kpi ${t.pending_count > 0 ? 'is-warn' : ''}"><span class="pso-kpi-label">Ventende</span><span class="pso-kpi-val">${esc(t.pending_count)}</span></div>
                    <div class="pso-kpi"><span class="pso-kpi-label">Planlagt omsetning</span><span class="pso-kpi-val">${esc(money(t.planned_revenue))}</span></div>
                </div>
                <section class="pso-card">
                    <div class="pso-card-head"><h3 class="pso-card-title">Statusfordeling</h3></div>
                    ${renderStackedBar([
                        { label: 'Fullførte', value: t.completed_count, cls: 'pso-seg-green' },
                        { label: 'Bekreftede', value: t.confirmed_count, cls: 'pso-seg-teal' },
                        { label: 'Ventende', value: t.pending_count, cls: 'pso-seg-amber' },
                    ])}
                </section>
                <section class="pso-card">
                    <div class="pso-card-head"><h3 class="pso-card-title">Bestillinger per måned</h3></div>
                    ${renderColumnChart(t.period_bars, false)}
                </section>`;
        }

        // Sales
        return `
            <div class="pso-kpis">
                <div class="pso-kpi is-accent"><span class="pso-kpi-label">Reelle ordrer</span><span class="pso-kpi-val">${esc(t.order_count)}</span><span class="pso-kpi-sub">${esc(t.units_sold)} enheter solgt</span></div>
                <div class="pso-kpi"><span class="pso-kpi-label">Omsetning</span><span class="pso-kpi-val">${esc(money(t.revenue))}</span><span class="pso-kpi-sub">Testtransaksjoner ekskludert</span></div>
                <div class="pso-kpi ${t.unshipped_count > 0 ? 'is-warn' : ''}"><span class="pso-kpi-label">Ikke sendt</span><span class="pso-kpi-val">${esc(t.unshipped_count)}</span><span class="pso-kpi-sub">${esc(t.shipped_count)} sendt</span></div>
                <div class="pso-kpi"><span class="pso-kpi-label">Lagerbeholdning</span><span class="pso-kpi-val">${t.stock_quantity != null ? esc(t.stock_quantity) : '–'}</span></div>
            </div>
            <section class="pso-card">
                <div class="pso-card-head"><h3 class="pso-card-title">Leveringsstatus</h3></div>
                ${renderStackedBar([
                    { label: 'Sendt', value: t.shipped_count, cls: 'pso-seg-green' },
                    { label: 'Venter utsending', value: t.unshipped_count, cls: 'pso-seg-amber' },
                ])}
            </section>
            <section class="pso-card">
                <div class="pso-card-head"><h3 class="pso-card-title">Omsetning per måned</h3></div>
                ${renderColumnChart(t.period_bars, true)}
            </section>`;
    }

    function renderKommende(overview) {
        const mod = overview.module;
        const u = overview.upcoming || {};

        if (mod === 'rental') {
            const tl = Array.isArray(u.timeline) ? u.timeline : [];
            const gaps = Array.isArray(u.free_gaps) ? u.free_gaps : [];
            return `
                <section class="pso-card">
                    <div class="pso-card-head">
                        <h3 class="pso-card-title">Neste utleiedag</h3>
                        <span class="pso-card-note">Siste bookede dag: ${esc(fmtDate(u.last_rental_day))}</span>
                    </div>
                    <div class="pso-milestone is-next">
                        <small>Neste godkjente utleie</small>
                        <strong>${esc(fmtDate(u.next_rental_day))}</strong>
                    </div>
                </section>
                <section class="pso-card">
                    <div class="pso-card-head">
                        <h3 class="pso-card-title">Kommende tidslinje</h3>
                        <span class="pso-card-note">${esc(tl.length)} perioder (uten persondata)</span>
                    </div>
                    ${tl.length ? `<div class="pso-timeline">${tl.map((row) => `
                        <div class="pso-tl-row ${row.kind === 'unavailable' ? 'is-unavailable' : ''}">
                            <div>
                                <strong>${esc(fmtDate(row.start_date))}${row.end_date && row.end_date !== row.start_date ? ` – ${esc(fmtDate(row.end_date))}` : ''}</strong>
                                <span class="pso-card-note" style="margin-left:8px">${esc(row.days)} ${row.days === 1 ? 'dag' : 'dager'}</span>
                            </div>
                            <div>
                                ${row.kind === 'unavailable'
                                    ? '<span class="pso-tl-tag is-closed">Sperret</span>'
                                    : (row.unpaid
                                        ? `<span class="pso-tl-tag is-unpaid">Ubetalt · ${esc(money(row.amount))}</span>`
                                        : '<span class="pso-tl-tag">Godkjent utleie</span>')}
                            </div>
                        </div>`).join('')}</div>` : '<p class="pso-card-note">Ingen kommende godkjente utleier eller sperreperioder.</p>'}
                </section>
                <section class="pso-card">
                    <div class="pso-card-head">
                        <h3 class="pso-card-title">Ledige perioder frem til siste bookede dag</h3>
                    </div>
                    ${gaps.length ? `<div class="pso-gaps">${gaps.map((g) => `<span class="pso-gap-pill">${esc(fmtDate(g.start_date))}${g.end_date !== g.start_date ? ` – ${esc(fmtDate(g.end_date))}` : ''} (${esc(g.days)} d)</span>`).join('')}</div>`
                        : '<p class="pso-card-note">Ingen ledige luker registrert i perioden.</p>'}
                </section>`;
        }

        if (mod === 'membership') {
            const wins = Array.isArray(u.windows) ? u.windows : [];
            return `
                <div class="pso-kpis">
                    ${wins.map((w) => `
                        <div class="pso-kpi ${w.days === 30 && w.count > 0 ? 'is-warn' : ''}">
                            <span class="pso-kpi-label">${esc(w.label)}</span>
                            <span class="pso-kpi-val">${esc(w.count)}</span>
                            <span class="pso-kpi-sub">Forventet: ${esc(money(w.expected_amount))}</span>
                        </div>`).join('')}
                    <div class="pso-kpi is-accent">
                        <span class="pso-kpi-label">Samlet neste 90 dager</span>
                        <span class="pso-kpi-val">${esc(u.total_upcoming_90)}</span>
                        <span class="pso-kpi-sub">Forventet: ${esc(money(u.expected_amount_90))}</span>
                    </div>
                </div>
                <section class="pso-card">
                    <div class="pso-card-head">
                        <h3 class="pso-card-title">Kalender-heatmap · kommende fornyelser</h3>
                        <span class="pso-card-note">Neste 12 måneder · 4 uker per måned</span>
                    </div>
                    ${renderCalendarHeatmap(u.upcoming_heatmap, u.heatmap_start, u.heatmap_end, 'Ingen medlemskap som forfaller de neste 12 månedene.', 'kommende fornyelser')}
                </section>`;
        }

        if (mod === 'events') {
            const daysText = u.days_until == null ? 'Ikke satt'
                : u.days_until > 0 ? `Om ${u.days_until} ${u.days_until === 1 ? 'dag' : 'dager'}`
                : u.days_until === 0 ? 'I dag' : `Avsluttet (${Math.abs(u.days_until)} d siden)`;
            return `
                <div class="pso-kpis">
                    <div class="pso-kpi is-accent"><span class="pso-kpi-label">Arrangementsdato</span><span class="pso-kpi-val" style="font-size:18px">${esc(fmtDate(u.start_date))}</span><span class="pso-kpi-sub">${esc(daysText)}</span></div>
                    <div class="pso-kpi"><span class="pso-kpi-label">Tidspunkt</span><span class="pso-kpi-val" style="font-size:18px">${esc(fmtTime(u.start_time) || '–')}${u.end_time ? ` – ${esc(fmtTime(u.end_time))}` : ''}</span></div>
                    <div class="pso-kpi"><span class="pso-kpi-label">Ledige plasser</span><span class="pso-kpi-val">${u.remaining_spots != null ? esc(u.remaining_spots) : 'Ubegrenset'}</span></div>
                    <div class="pso-kpi"><span class="pso-kpi-label">Innsjekk</span><span class="pso-kpi-val" style="font-size:16px">${u.checkin_ready ? 'Klar nå' : 'Åpner på startdato'}</span></div>
                </div>`;
        }

        if (mod === 'reservations') {
            const days = Array.isArray(u.days) ? u.days : [];
            return `
                <section class="pso-card">
                    <div class="pso-card-head">
                        <h3 class="pso-card-title">Kommende timer gruppert per dag</h3>
                        <span class="pso-card-note">${esc(u.total_upcoming || 0)} kommende timer</span>
                    </div>
                    ${days.length ? `<div class="pso-timeline">${days.map((d) => `
                        <div class="pso-tl-row">
                            <strong>${esc(fmtDate(d.date))}</strong>
                            <div>
                                <span class="pso-tl-tag">${esc(d.count)} ${d.count === 1 ? 'time' : 'timer'}</span>
                                ${d.pending_count > 0 ? `<span class="pso-tl-tag is-unpaid" style="margin-left:6px">${esc(d.pending_count)} venter</span>` : ''}
                            </div>
                        </div>`).join('')}</div>` : '<p class="pso-card-note">Ingen kommende timebestillinger.</p>'}
                </section>`;
        }

        // Sales
        return `
            <div class="pso-kpis">
                <div class="pso-kpi ${u.unshipped_count > 0 ? 'is-warn' : 'is-accent'}">
                    <span class="pso-kpi-label">Ventende leveranser</span>
                    <span class="pso-kpi-val">${esc(u.unshipped_count || 0)}</span>
                    <span class="pso-kpi-sub">Reelle ordrer som ikke er sendt</span>
                </div>
                <div class="pso-kpi ${u.low_stock ? 'is-warn' : ''}">
                    <span class="pso-kpi-label">Lagerstatus</span>
                    <span class="pso-kpi-val">${u.stock_quantity != null ? esc(u.stock_quantity) : '–'}</span>
                    <span class="pso-kpi-sub">${u.low_stock ? 'Lav beholdning' : 'Tilgjengelig'}</span>
                </div>
            </div>`;
    }

    function renderAllServices(data) {
        const sections = data.sections || {};
        const entries = Object.entries(sections);
        if (!entries.length) {
            return '<div class="pso-state-box">Ingen tjenestemoduler er tilgjengelige for din bruker.</div>';
        }
        return entries.map(([mod, sec]) => {
            const items = Array.isArray(sec.items) ? sec.items : [];
            const maxMetric = Math.max(1, ...items.map((it) => {
                if (mod === 'rental') return Number(it.reserved_days || 0);
                if (mod === 'membership') return Number(it.active_members || 0);
                if (mod === 'events') return Number(it.registered_count || 0);
                if (mod === 'reservations') return Number(it.total_bookings || 0);
                return Number(it.order_count || 0);
            }));

            return `<section class="pso-card pso-all-section">
                <div class="pso-card-head">
                    <h3 class="pso-card-title">${esc(sec.label)}</h3>
                    <span class="pso-card-note">${esc(items.length)} tjenester · målt i ${esc(sec.unit)}</span>
                </div>
                ${items.length ? items.map((it) => {
                    let metricVal = 0, metricText = '';
                    if (mod === 'rental') {
                        metricVal = Number(it.reserved_days || 0);
                        metricText = `${metricVal} d · ${money(it.unpaid_planned_income)} ubetalt`;
                    } else if (mod === 'membership') {
                        metricVal = Number(it.active_members || 0);
                        metricText = `${metricVal} aktive · ${it.total_renewals} fornyelser`;
                    } else if (mod === 'events') {
                        metricVal = Number(it.registered_count || 0);
                        metricText = `${metricVal}${it.capacity ? ` / ${it.capacity}` : ''} påmeldt`;
                    } else if (mod === 'reservations') {
                        metricVal = Number(it.total_bookings || 0);
                        metricText = `${metricVal} totalt · ${it.upcoming_count} kommende`;
                    } else {
                        metricVal = Number(it.order_count || 0);
                        metricText = `${metricVal} ordrer · ${money(it.revenue)}`;
                    }
                    const pct = Math.max(4, Math.round((metricVal / maxMetric) * 100));
                    return `<button type="button" class="pso-all-row" data-pso-open-module="${esc(mod)}" data-pso-open-id="${esc(it.id)}" data-pso-open-name="${esc(it.name)}">
                        <span class="pso-all-name">${esc(it.name)}${it.pending_count > 0 ? ` <span class="pso-pill is-unpaid">${esc(it.pending_count)} venter</span>` : ''}</span>
                        <span class="pso-all-bar-cell"><span class="pso-bar-track" style="height:10px"><span class="pso-bar-seg pso-seg-teal" style="width:${pct}%"></span></span></span>
                        <span class="pso-all-metric">${esc(metricText)}</span>
                    </button>`;
                }).join('') : '<p class="pso-card-note">Ingen registrerte tjenester i denne modulen.</p>'}
            </section>`;
        }).join('');
    }

    let dialogEl = null;

    function createDialog() {
        dialogEl?.remove();
        const d = document.createElement('dialog');
        d.className = 'pso-dialog';
        d.id = 'portal-service-overview-dialog';
        d.setAttribute('aria-labelledby', 'pso-dialog-title');
        d.innerHTML = `
            <header class="pso-header">
                <div class="pso-head-meta">
                    <span class="pso-eyebrow" id="pso-dialog-eyebrow"></span>
                    <h2 class="pso-title" id="pso-dialog-title"></h2>
                </div>
                <div class="pso-head-actions">
                    <button type="button" class="pso-scope-btn" id="pso-scope-toggle" aria-pressed="false">Alle tjenester</button>
                    <button type="button" class="pso-close" id="pso-dialog-close" aria-label="Lukk oversikten">×</button>
                </div>
            </header>
            <div class="pso-tabs" role="tablist" aria-label="Tjenesteoversikt" id="pso-tablist">
                <button type="button" class="pso-tab" role="tab" data-pso-tab="totalt" aria-selected="true">Totalt</button>
                <button type="button" class="pso-tab" role="tab" data-pso-tab="nytt" aria-selected="false">Nytt <span class="pso-tab-badge" id="pso-nytt-badge" hidden>0</span></button>
                <button type="button" class="pso-tab" role="tab" data-pso-tab="kommende" aria-selected="false">Kommende</button>
            </div>
            <div class="pso-body" id="pso-dialog-body"></div>`;
        document.body.appendChild(d);
        dialogEl = d;
        return d;
    }

    async function openSalesOrderFromMottak(orderId, dialog) {
        if (!orderId) return;
        dialog.close();
        if (typeof window.PortalOpenSalesOrder === 'function') {
            await window.PortalOpenSalesOrder(orderId);
            return;
        }
        const salesTab = document.querySelector('[data-bs-target="#tab-sales"], a[href="#tab-sales"]');
        if (salesTab && window.bootstrap?.Tab) window.bootstrap.Tab.getOrCreateInstance(salesTab).show();
        const txTab = document.querySelector('a[href="#sales-transactions"],[data-bs-target="#sales-transactions"]');
        if (txTab && window.bootstrap?.Tab) window.bootstrap.Tab.getOrCreateInstance(txTab).show();
        if (typeof window.SalesAdminShowOrder === 'function') {
            await window.SalesAdminShowOrder(String(orderId));
        }
    }

    async function openServiceOverview(item) {
        const mod = normalizeModule(item?.module);
        const id = String(item?.source_id || item?.id || '');
        if (!mod || !id) throw new Error('Ugyldig tjeneste.');

        const dialog = createDialog();
        const eyebrow = dialog.querySelector('#pso-dialog-eyebrow');
        const titleEl = dialog.querySelector('#pso-dialog-title');
        const body = dialog.querySelector('#pso-dialog-body');
        const tablist = dialog.querySelector('#pso-tablist');
        const scopeBtn = dialog.querySelector('#pso-scope-toggle');
        const closeBtn = dialog.querySelector('#pso-dialog-close');
        const nyttTab = dialog.querySelector('[data-pso-tab="nytt"]');
        const nyttBadge = dialog.querySelector('#pso-nytt-badge');

        const state = {
            module: mod,
            serviceId: id,
            name: item?.name || MODULE_LABELS[mod] || 'Tjeneste',
            activeTab: 'totalt',
            scopeAll: false,
            overview: null,
            overviewError: null,
            noticeRows: [],
            noticeReceipts: [],
            noticeUnreadCount: 0,
            noticeSnapshot: null,
            noticeMore: false,
            noticeOffset: 0,
            noticeCsrf: '',
            decisionTokens: {},
            noticeError: null,
            allData: null,
            allError: null,
            acting: false,
        };

        eyebrow.textContent = `Se på · ${MODULE_LABELS[mod] || mod}`;
        titleEl.textContent = state.name;
        body.innerHTML = '<div class="pso-state-box">Henter oversikt og mottak …</div>';

        const updateNyttBadge = () => {
            const count = state.noticeRows.length;
            const highlight = count > 0;
            nyttTab.classList.toggle('is-highlighted', highlight);
            nyttBadge.hidden = !highlight;
            nyttBadge.textContent = String(count);
        };

        const setTab = (tab) => {
            state.activeTab = tab;
            dialog.querySelectorAll('.pso-tab').forEach((btn) => {
                btn.setAttribute('aria-selected', String(btn.dataset.psoTab === tab));
            });
            renderBody();
        };

        const bindHeatmaps = () => {
            body.querySelectorAll('[data-pso-heatmap]').forEach((wrap) => {
                const readout = wrap.querySelector('[data-hm-readout]');
                if (!readout) return;
                wrap.addEventListener('click', (e) => {
                    const cell = e.target.closest('.pso-hm-cell[data-hm-info]');
                    if (cell) readout.textContent = cell.dataset.hmInfo;
                });
                wrap.addEventListener('mouseover', (e) => {
                    const cell = e.target.closest('.pso-hm-cell[data-hm-info]');
                    if (cell) readout.textContent = cell.dataset.hmInfo;
                });
            });
        };

        const decideRow = async (row, action, errEl) => {
            if (state.acting) return;
            state.acting = true;
            if (errEl) errEl.textContent = '';
            body.querySelectorAll('button').forEach((b) => { b.disabled = true; });
            let decided = false;
            try {
                if (['event_registration', 'event_ticket'].includes(row.source_type)) {
                    await apiJson(action === 'approve' ? '/api/approve_registration.php' : '/api/reject_registration.php', {
                        registration_id: row.registration_id || row.resource_id,
                        approval_reason: 'manual approval',
                        rejection_reason: 'Avslått av administrator',
                    });
                } else if (row.source_type === 'rental_request') {
                    const fresh = await apiJson('/api/get_rental_schedule.php?request_id=' + encodeURIComponent(row.resource_id));
                    const schedule = (fresh.requests || []).find((r) => String(r.id) === String(row.resource_id));
                    if (!schedule?.decision_version) {
                        throw new Error('Forespørselen kunne ikke bekreftes. Prøv igjen.');
                    }
                    await apiJson('/api/update_rental_schedule.php', {
                        id: row.resource_id,
                        csrf_token: state.decisionTokens.rental,
                        expected_version: schedule.decision_version,
                        status: action === 'approve' ? 'approved' : 'rejected',
                    });
                } else if (row.source_type === 'service_booking') {
                    await apiJson('/api/services/respond_booking.php', {
                        booking_id: row.resource_id,
                        action,
                        csrf_token: state.decisionTokens.service,
                    });
                } else {
                    throw new Error('Denne registreringen behandles i sin modul.');
                }
                decided = true;
                if (row.is_unread && row.receipt) {
                    await apiJson('/api/notice_feed.php', { csrf_token: state.noticeCsrf, receipts: [row.receipt] });
                }
                document.dispatchEvent(new CustomEvent('portal:content-committed'));
                window.TenantNotifications?.refresh?.();
                await loadAll(false);
            } catch (error) {
                if (errEl) {
                    errEl.textContent = decided
                        ? 'Behandlingen er lagret, men varselet kunne ikke kvitteres.'
                        : (error.message || 'Kunne ikke behandle forespørselen.');
                }
            } finally {
                state.acting = false;
                renderBody();
            }
        };

        const acknowledgeUnread = async (errEl) => {
            if (state.acting || !state.noticeReceipts.length) return;
            state.acting = true;
            if (errEl) errEl.textContent = '';
            body.querySelectorAll('button').forEach((b) => { b.disabled = true; });
            try {
                await apiJson('/api/notice_feed.php', { csrf_token: state.noticeCsrf, receipts: state.noticeReceipts });
                window.TenantNotifications?.refresh?.();
                await loadAll(false);
            } catch (error) {
                if (errEl) errEl.textContent = error.message || 'Kunne ikke kvittere varslene.';
            } finally {
                state.acting = false;
                renderBody();
            }
        };

        const loadMoreNotices = async () => {
            if (state.acting || !state.noticeMore) return;
            state.acting = true;
            try {
                const params = new URLSearchParams({
                    module: noticeModuleKey(state.module),
                    service_id: state.serviceId,
                    offset: String(state.noticeOffset),
                    ...(state.noticeSnapshot ? { snapshot: state.noticeSnapshot } : {}),
                });
                const res = await apiJson('/api/notice_feed.php?' + params);
                state.noticeCsrf = res.csrf_token || state.noticeCsrf;
                state.decisionTokens = res.decision_tokens || state.decisionTokens;
                const d = res.details || {};
                const extra = Array.isArray(d.rows) ? d.rows : [];
                state.noticeRows = state.noticeRows.concat(extra);
                if (d.receipt) state.noticeReceipts.push(d.receipt);
                state.noticeMore = Boolean(d.more);
                state.noticeOffset = Number(d.next_offset || state.noticeOffset);
                updateNyttBadge();
            } catch (error) {
                state.noticeError = error.message || 'Kunne ikke hente flere registreringer.';
            } finally {
                state.acting = false;
                renderBody();
            }
        };

        const renderNytt = () => {
            if (state.noticeError && !state.noticeRows.length) {
                body.innerHTML = `<div class="pso-state-box is-error">${esc(state.noticeError)}<br><button type="button" class="pso-retry-btn" id="pso-retry-btn">Prøv igjen</button></div>`;
                body.querySelector('#pso-retry-btn')?.addEventListener('click', () => loadAll(false));
                return;
            }
            const errId = 'pso-mottak-err';
            if (!state.noticeRows.length) {
                body.innerHTML = '<div class="pso-state-box">Ingen nye registreringer eller ventende forespørsler for denne tjenesten.</div>';
                return;
            }
            const unreadTotal = state.noticeRows.filter((r) => r.is_unread).length;
            const pendingTotal = state.noticeRows.filter((r) => r.can_decide).length;

            body.innerHTML = `
                <div class="pso-mottak-toolbar">
                    <span class="pso-mottak-summary">${esc(state.noticeRows.length)} saker i mottak${pendingTotal ? ` · ${esc(pendingTotal)} venter svar` : ''}</span>
                    ${unreadTotal > 0 ? `<button type="button" class="pso-ack-btn" id="pso-ack-all">Jeg er oppdatert (${esc(unreadTotal)})</button>` : ''}
                </div>
                <p class="pso-mottak-error" id="${errId}" role="alert">${state.noticeError ? esc(state.noticeError) : ''}</p>
                <div class="pso-mottak-list" id="pso-mottak-list"></div>
                ${state.noticeMore ? '<div style="margin-top:12px;text-align:center"><button type="button" class="pso-btn-secondary" id="pso-load-more">Vis flere</button></div>' : ''}`;

            const errEl = body.querySelector(`#${errId}`);
            body.querySelector('#pso-ack-all')?.addEventListener('click', () => acknowledgeUnread(errEl));
            body.querySelector('#pso-load-more')?.addEventListener('click', loadMoreNotices);

            const list = body.querySelector('#pso-mottak-list');
            state.noticeRows.forEach((row) => {
                const paid = ['paid', 'completed', 'betalt'].includes(String(row.payment_status || '').toLowerCase());
                const card = document.createElement('article');
                card.className = `pso-mottak-card ${row.can_decide ? 'is-pending' : (row.is_unread ? 'is-unread' : '')}`;

                const facts = [];
                facts.push(['Registrert', fmtDateTime(row.created_at)]);
                facts.push(['Status', STATUS_LABELS[row.status] || row.status || 'Registrert']);
                if (['rental_request', 'rental_contract'].includes(row.source_type)) {
                    facts.push(['Fra', `${fmtDate(row.start_date)}${row.start_time ? ` kl. ${fmtTime(row.start_time)}` : ''}`]);
                    facts.push(['Til', `${fmtDate(row.end_date)}${row.end_time ? ` kl. ${fmtTime(row.end_time)}` : ''}`]);
                }
                if (row.source_type === 'service_booking') {
                    facts.push(['Avtalt time', `${fmtDate(row.booking_date)} · ${fmtTime(row.start_time)}–${fmtTime(row.end_time)}`]);
                    if (row.staff_name) facts.push(['Utføres av', row.staff_name]);
                }
                if (['event_registration', 'event_ticket'].includes(row.source_type)) {
                    facts.push(['Billettpris', money(row.ticket_price)]);
                    facts.push(['Å betale', money(row.amount_due)]);
                }
                if (['membership', 'membership_renewal'].includes(row.source_type)) {
                    facts.push(['Beløp', money(row.amount)]);
                }
                if (row.source_type === 'sales_order') {
                    facts.push(['Ordre', row.order_number || '–']);
                    facts.push(['Ordresum', money(row.order_total ?? row.amount)]);
                }
                if (row.email) facts.push(['E-post', row.email]);
                if (row.phone) facts.push(['Telefon', row.phone]);

                card.innerHTML = `
                    <div class="pso-mottak-top">
                        <div class="pso-mottak-badges">
                            ${row.is_unread ? '<span class="pso-pill is-new">Ny</span>' : ''}
                            <span class="pso-pill">${esc(KIND_LABELS[row.source_type] || 'Registrering')}</span>
                            <span class="pso-pill ${paid ? 'is-paid' : 'is-unpaid'}">${esc(PAY_LABELS[String(row.payment_status || '').toLowerCase()] || 'Uavklart')}</span>
                        </div>
                    </div>
                    <h3 class="pso-mottak-name">${esc(row.customer_name || 'Kunde')}</h3>
                    <dl class="pso-facts">${facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>`;

                if (row.source_type === 'sales_order' && row.order_id) {
                    const act = document.createElement('div');
                    act.className = 'pso-mottak-actions';
                    const btn = document.createElement('button');
                    btn.type = 'button';
                    btn.className = 'pso-btn-approve';
                    btn.textContent = 'Åpne salgsordre';
                    btn.addEventListener('click', () => openSalesOrderFromMottak(row.order_id, dialog));
                    act.append(btn);
                    card.append(act);
                } else if (row.can_decide) {
                    const act = document.createElement('div');
                    act.className = 'pso-mottak-actions';
                    const rej = document.createElement('button');
                    rej.type = 'button';
                    rej.className = 'pso-btn-reject';
                    rej.textContent = 'Avslå';
                    rej.addEventListener('click', () => decideRow(row, 'reject', errEl));
                    const app = document.createElement('button');
                    app.type = 'button';
                    app.className = 'pso-btn-approve';
                    app.textContent = 'Godkjenn';
                    app.addEventListener('click', () => decideRow(row, 'approve', errEl));
                    act.append(rej, app);
                    card.append(act);
                }
                list.append(card);
            });
        };

        const renderBody = () => {
            if (state.scopeAll) {
                tablist.hidden = true;
                eyebrow.textContent = 'Samlet oversikt · Alle tilgjengelige tjenester';
                titleEl.textContent = 'Tjenesteoversikt';
                if (state.allError) {
                    body.innerHTML = `<div class="pso-state-box is-error">${esc(state.allError)}<br><button type="button" class="pso-retry-btn" id="pso-retry-all">Prøv igjen</button></div>`;
                    body.querySelector('#pso-retry-all')?.addEventListener('click', loadAllServices);
                    return;
                }
                if (!state.allData) {
                    body.innerHTML = '<div class="pso-state-box">Henter samlet tjenesteoversikt …</div>';
                    return;
                }
                body.innerHTML = renderAllServices(state.allData);
                body.querySelectorAll('[data-pso-open-module]').forEach((btn) => {
                    btn.addEventListener('click', () => {
                        state.scopeAll = false;
                        scopeBtn.setAttribute('aria-pressed', 'false');
                        scopeBtn.textContent = 'Alle tjenester';
                        state.module = btn.dataset.psoOpenModule;
                        state.serviceId = btn.dataset.psoOpenId;
                        state.name = btn.dataset.psoOpenName;
                        loadAll(true);
                    });
                });
                return;
            }

            tablist.hidden = false;
            eyebrow.textContent = `Se på · ${MODULE_LABELS[state.module] || state.module}`;
            titleEl.textContent = state.overview?.service?.name || state.name;

            if (state.activeTab === 'nytt') {
                renderNytt();
                return;
            }
            if (state.overviewError) {
                body.innerHTML = `<div class="pso-state-box is-error">${esc(state.overviewError)}<br><button type="button" class="pso-retry-btn" id="pso-retry-btn">Prøv igjen</button></div>`;
                body.querySelector('#pso-retry-btn')?.addEventListener('click', () => loadAll(false));
                return;
            }
            if (!state.overview) {
                body.innerHTML = '<div class="pso-state-box">Henter oversikt …</div>';
                return;
            }
            body.innerHTML = state.activeTab === 'kommende'
                ? renderKommende(state.overview)
                : renderTotalt(state.overview);
            bindHeatmaps();
        };

        const loadAllServices = async () => {
            state.allData = null;
            state.allError = null;
            renderBody();
            try {
                state.allData = await apiJson('/api/portal_service_overview.php?scope=all');
            } catch (error) {
                state.allError = error.message || 'Kunne ikke hente samlet oversikt.';
            }
            renderBody();
        };

        const loadAll = async (autoSelectTab) => {
            state.overviewError = null;
            state.noticeError = null;
            const ovUrl = '/api/portal_service_overview.php?' + new URLSearchParams({
                module: state.module,
                service_id: state.serviceId,
            });
            const ntUrl = '/api/notice_feed.php?' + new URLSearchParams({
                module: noticeModuleKey(state.module),
                service_id: state.serviceId,
                offset: '0',
                include_pending: '1',
            });

            const [ovRes, ntRes] = await Promise.allSettled([apiJson(ovUrl), apiJson(ntUrl)]);
            if (ovRes.status === 'fulfilled') {
                state.overview = ovRes.value;
            } else {
                state.overview = null;
                state.overviewError = ovRes.reason?.message || 'Kunne ikke hente tjenesteoversikten.';
            }

            if (ntRes.status === 'fulfilled') {
                const res = ntRes.value;
                const d = res.details || {};
                state.noticeRows = Array.isArray(d.rows) ? d.rows : [];
                state.noticeUnreadCount = Number(d.unread_count || 0);
                state.noticeReceipts = state.noticeUnreadCount > 0 && d.receipt ? [d.receipt] : [];
                state.noticeSnapshot = d.snapshot || null;
                state.noticeMore = Boolean(d.more);
                state.noticeOffset = Number(d.next_offset || 0);
                state.noticeCsrf = res.csrf_token || '';
                state.decisionTokens = res.decision_tokens || {};
            } else {
                state.noticeRows = [];
                state.noticeReceipts = [];
                state.noticeError = ntRes.reason?.message || 'Kunne ikke hente nye registreringer.';
            }

            updateNyttBadge();
            if (autoSelectTab) {
                const hasAttention = state.noticeRows.length > 0;
                setTab(hasAttention ? 'nytt' : 'totalt');
            } else {
                renderBody();
            }
        };

        dialog.querySelectorAll('.pso-tab').forEach((btn) => {
            btn.addEventListener('click', () => setTab(btn.dataset.psoTab));
        });
        scopeBtn.addEventListener('click', () => {
            state.scopeAll = !state.scopeAll;
            scopeBtn.setAttribute('aria-pressed', String(state.scopeAll));
            scopeBtn.textContent = state.scopeAll ? 'Tilbake til tjenesten' : 'Alle tjenester';
            if (state.scopeAll && !state.allData) {
                loadAllServices();
            } else {
                renderBody();
            }
        });
        closeBtn.addEventListener('click', () => dialog.close());
        dialog.addEventListener('cancel', (e) => { if (state.acting) e.preventDefault(); });
        dialog.addEventListener('close', () => { dialog.remove(); if (dialogEl === dialog) dialogEl = null; });

        dialog.showModal();
        await loadAll(true);
    }

    window.PortalServiceOverview = {
        open: openServiceOverview,
    };
})();
