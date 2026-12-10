/* Customer LTV overview, search, and tabbed customer card modal for Super preview. */
(() => {
    'use strict';

    const readData = () => {
        try { return JSON.parse(document.getElementById('pwp-data')?.textContent || '{}'); }
        catch { return {}; }
    };

    const node = (tag, text, className) => {
        const el = document.createElement(tag);
        if (text !== undefined && text !== null) el.textContent = String(text);
        if (className) el.className = className;
        return el;
    };

    const formatNok = amount => {
        const num = Number(amount || 0);
        return 'kr ' + Math.round(num).toLocaleString('nb-NO');
    };

    const initialsOf = name => {
        const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
        if (!parts.length) return '?';
        if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
        return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
    };

    async function apiGet(params) {
        const query = new URLSearchParams(params);
        const response = await fetch('/api/portal_customers_ltv.php?' + query.toString(), {
            credentials: 'same-origin',
            cache: 'no-store',
            headers: { Accept: 'application/json' }
        });
        const result = await response.json();
        if (!response.ok || !result.success) {
            throw new Error(result.message || 'Kunne ikke hente kundedata.');
        }
        return result;
    }

    async function apiPost(body) {
        const data = readData();
        const response = await fetch('/api/portal_customers_ltv.php', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({ ...body, csrf_token: data.payment_csrf })
        });
        const result = await response.json();
        if (!response.ok || !result.success) {
            throw new Error(result.message || 'Handlingen kunne ikke utføres.');
        }
        return result;
    }

    async function fetchTop() {
        const result = await apiGet({ action: 'top' });
        const payload = { customers: Array.isArray(result.customers) ? result.customers : [] };
        if (result.summary && typeof result.summary === 'object') {
            payload.summary = result.summary;
        }
        return payload;
    }

    function renderKpiStrip(items) {
        const strip = node('div', undefined, 'pc-kpi-strip');
        for (const item of items) {
            const tile = node('div', undefined, 'pc-kpi');
            tile.append(
                node('span', item.label, 'pc-kpi-label'),
                node('strong', item.value, 'pc-kpi-value')
            );
            strip.append(tile);
        }
        return strip;
    }

    async function openOverview(initialOptions = {}) {
        const workspace = window.PortalWorkspace;
        if (!workspace?.showTemporary) {
            throw new Error('Kundeoversikten er ikke tilgjengelig.');
        }

        let currentQuery = typeof initialOptions.query === 'string' ? initialOptions.query : '';
        let currentFilter = ['highest_ltv', 'recent', 'needs_followup'].includes(initialOptions.filter)
            ? initialOptions.filter : 'highest_ltv';
        let requestSerial = 0;
        let debounceTimer = null;
        let destroyed = false;

        const host = node('div', undefined, 'ps-compact pc-overview');
        const opened = workspace.showTemporary(host, 'Kundetopp og kundesøk', {
            onClose: () => {
                destroyed = true;
                clearTimeout(debounceTimer);
            }
        });
        if (!opened) return;

        const kpiWrap = node('div');
        const controls = node('div', undefined, 'pc-controls');
        const searchRow = node('div', undefined, 'pc-search-row');
        const searchInput = node('input', undefined, 'pc-search-input');
        searchInput.type = 'search';
        searchInput.placeholder = 'Søk på navn, telefon, e-post eller medlemskode …';
        searchInput.setAttribute('aria-label', 'Søk etter kunde');
        searchInput.value = currentQuery;
        searchRow.append(searchInput);

        const filters = node('div', undefined, 'pc-filter-bar');
        filters.setAttribute('role', 'tablist');
        filters.setAttribute('aria-label', 'Hurtigfiltre');
        const filterDefs = [
            { key: 'highest_ltv', label: 'Høyest LTV' },
            { key: 'recent', label: 'Sist aktive' },
            { key: 'needs_followup', label: 'Trenger oppfølging' }
        ];
        const filterButtons = new Map();
        for (const def of filterDefs) {
            const btn = node('button', def.label, 'ps-tab');
            btn.type = 'button';
            btn.setAttribute('role', 'tab');
            btn.dataset.pcFilter = def.key;
            btn.addEventListener('click', () => {
                if (currentFilter === def.key) return;
                currentFilter = def.key;
                updateFilterState();
                load();
            });
            filterButtons.set(def.key, btn);
            filters.append(btn);
        }

        const updateFilterState = () => {
            for (const [key, btn] of filterButtons.entries()) {
                const active = key === currentFilter;
                btn.classList.toggle('is-active', active);
                btn.setAttribute('aria-selected', String(active));
            }
        };
        updateFilterState();

        controls.append(searchRow, filters);
        const listHost = node('div', undefined, 'pc-list-host');
        host.append(kpiWrap, controls, listHost);

        async function load() {
            const serial = ++requestSerial;
            listHost.replaceChildren(node('p', 'Henter kunder …', 'portal-staff-muted'));
            try {
                const data = await apiGet({
                    action: 'overview',
                    q: currentQuery,
                    filter: currentFilter
                });
                if (destroyed || serial !== requestSerial) return;

                if (data.can_see_membership === false) {
                    searchInput.placeholder = 'Søk på navn, telefon eller e-post …';
                }

                kpiWrap.replaceChildren();
                if (data.summary) {
                    kpiWrap.append(renderKpiStrip([
                        { label: 'Betalende kunder', value: String(data.summary.total_customers) },
                        { label: 'Samlet LTV', value: formatNok(data.summary.total_ltv) },
                        { label: 'Snitt-LTV', value: formatNok(data.summary.avg_ltv) },
                        { label: 'Gjenkjøpsrate', value: `${data.summary.repeat_rate} %` }
                    ]));
                }

                const customers = Array.isArray(data.customers) ? data.customers : [];
                if (!customers.length) {
                    const emptyText = currentQuery
                        ? `Ingen kunder matchet «${currentQuery}».`
                        : currentFilter === 'needs_followup'
                            ? 'Ingen kunder trenger oppfølging akkurat nå.'
                            : 'Ingen registrerte kunder å vise ennå.';
                    listHost.replaceChildren(node('p', emptyText, 'portal-staff-muted pc-empty'));
                    return;
                }

                const list = node('div', undefined, 'pc-customer-list');
                for (const customer of customers) {
                    const row = node('button', undefined, 'pc-customer-row');
                    row.type = 'button';
                    row.dataset.customerId = String(customer.id);

                    const avatar = node('span', initialsOf(customer.name), 'ps-avatar pc-row-avatar');
                    avatar.setAttribute('aria-hidden', 'true');

                    const main = node('span', undefined, 'pc-row-main');
                    const nameLine = node('span', undefined, 'pc-row-name-line');
                    nameLine.append(node('strong', customer.name));
                    if (customer.badge) {
                        nameLine.append(node('span', customer.badge, 'ps-badge ps-badge-ok'));
                    }
                    if (customer.followup_reason) {
                        nameLine.append(node('span', customer.followup_reason, 'ps-badge pc-badge-warn'));
                    }
                    const metaParts = [customer.email, customer.phone, customer.member_code ? `Medlem ${customer.member_code}` : null].filter(Boolean);
                    main.append(nameLine);
                    if (metaParts.length) {
                        main.append(node('span', metaParts.join(' · '), 'pc-row-meta'));
                    }

                    const metrics = node('span', undefined, 'pc-row-metrics');
                    metrics.append(node('strong', formatNok(customer.ltv), 'pc-row-ltv'));
                    const subMetrics = [];
                    if (Number(customer.orders) > 0) {
                        subMetrics.push(`${customer.orders} ${Number(customer.orders) === 1 ? 'kjøp' : 'kjøp'}`);
                    }
                    if (customer.last_active) {
                        subMetrics.push(customer.last_active);
                    }
                    metrics.append(node('span', subMetrics.join(' · ') || 'Ingen betalte kjøp', 'pc-row-sub'));

                    row.append(avatar, main, metrics);
                    row.addEventListener('click', () => {
                        openCustomer(String(customer.id), {
                            returnToOverview: { query: currentQuery, filter: currentFilter }
                        }).catch(err => {
                            listHost.prepend(node('p', err.message, 'ps-status'));
                        });
                    });
                    list.append(row);
                }
                listHost.replaceChildren(list);
            } catch (error) {
                if (destroyed || serial !== requestSerial) return;
                const retryBtn = node('button', 'Prøv igjen', 'ps-btn');
                retryBtn.type = 'button';
                retryBtn.addEventListener('click', load);
                listHost.replaceChildren(node('p', error.message, 'ps-status'), retryBtn);
            }
        }

        searchInput.addEventListener('input', () => {
            currentQuery = searchInput.value.trim();
            clearTimeout(debounceTimer);
            debounceTimer = setTimeout(load, 220);
        });

        await load();
    }

    function renderOverviewPane(pane, detail) {
        pane.replaceChildren();
        const m = detail.metrics || {};
        pane.append(renderKpiStrip([
            { label: 'Bekreftet LTV', value: formatNok(m.ltv) },
            { label: 'Bekreftede kjøp', value: String(m.orders || 0) },
            { label: 'Snitt per kjøp', value: formatNok(m.avg_order) },
            { label: 'Sist aktiv', value: m.last_active || '—' }
        ]));

        // Module breakdown card
        const breakdownCard = node('div', undefined, 'ps-card');
        breakdownCard.append(node('strong', 'Modulfordeling (bekreftet forbruk)'));
        const breakdown = Array.isArray(detail.breakdown) ? detail.breakdown : [];
        if (!detail.permissions?.has_ledger_access) {
            breakdownCard.append(node('p', 'Ingen aktive tjenestemoduler tilgjengelig for visning av forbruk.', 'portal-staff-muted'));
        } else if (!breakdown.length) {
            breakdownCard.append(node('p', 'Ingen bekreftede betalinger registrert ennå.', 'portal-staff-muted'));
        } else {
            const bars = node('div', undefined, 'pc-breakdown-list');
            for (const row of breakdown) {
                const item = node('div', undefined, 'pc-breakdown-item');
                const top = node('div', undefined, 'pc-breakdown-head');
                top.append(
                    node('span', `${row.label} (${row.orders} kjøp)`),
                    node('strong', `${formatNok(row.amount)} · ${row.share} %`)
                );
                const track = node('div', undefined, 'pc-bar-track');
                const fill = node('div', undefined, 'pc-bar-fill');
                fill.style.width = `${Math.max(4, Math.min(100, Number(row.share || 0)))}%`;
                track.append(fill);
                item.append(top, track);
                bars.append(item);
            }
            breakdownCard.append(bars);
        }
        pane.append(breakdownCard);

        // Contact info card
        const c = detail.customer || {};
        const contactCard = node('div', undefined, 'ps-card');
        contactCard.append(node('strong', 'Kontaktinformasjon'));
        const dl = node('dl', undefined, 'pc-dl');
        const rows = [
            ['E-post', c.email],
            ['Telefon', c.phone],
            ['Adresse', c.address],
            ['Firmanavn', c.company_name],
            ['Kundenummer', c.customer_code],
            ['Fødselsdato', c.date_of_birth],
            ['Registrert', c.created_at]
        ].filter(([, val]) => val !== null && val !== undefined && String(val).trim() !== '');
        if (!rows.length) {
            contactCard.append(node('p', 'Ingen kontaktopplysninger registrert.', 'portal-staff-muted'));
        } else {
            for (const [label, value] of rows) {
                dl.append(node('dt', label), node('dd', value));
            }
            contactCard.append(dl);
        }
        if (c.notes) {
            const noteBox = node('p', c.notes, 'pc-notes');
            contactCard.append(noteBox);
        }
        pane.append(contactCard);

        // Membership card (when allowed & present)
        if (detail.permissions?.can_see_membership && detail.membership) {
            const mem = detail.membership;
            const memCard = node('div', undefined, 'ps-card');
            memCard.append(node('strong', 'Medlemskap'));
            const mdl = node('dl', undefined, 'pc-dl');
            const mRows = [
                ['Status', mem.status_label],
                ['Plan', mem.plan_name],
                ['Medlemskode', mem.member_code],
                ['Innmeldt', mem.join_date],
                ['Utløper', mem.expiration_date]
            ].filter(([, val]) => val !== null && val !== undefined && String(val).trim() !== '');
            for (const [label, value] of mRows) {
                mdl.append(node('dt', label), node('dd', value));
            }
            memCard.append(mdl);
            pane.append(memCard);
        }
    }

    function renderHistoryPane(pane, detail, options = {}) {
        pane.replaceChildren();
        const history = Array.isArray(detail.history) ? detail.history : [];
        if (!detail.permissions?.has_ledger_access) {
            pane.append(node('p', 'Du har ikke modultilgang til transaksjonshistorikk.', 'portal-staff-muted'));
            return;
        }
        if (!history.length) {
            pane.append(node('p', 'Ingen registrert historikk på tvers av tilgjengelige moduler.', 'portal-staff-muted'));
            return;
        }

        const isPendingEntry = entry => !entry.is_test && (entry.payment_status_tone === 'warn' || entry.payment_status_tone === 'danger');
        const pendingEntries = history.filter(isPendingEntry);
        const testEntries = history.filter(entry => Boolean(entry.is_test));
        const canToggleTest = Boolean(detail.permissions?.can_toggle_test);
        const customerId = detail.customer?.id || '';

        const statusBanner = node('p', options.statusMessage || '', 'ps-status');
        statusBanner.setAttribute('role', 'status');
        statusBanner.hidden = !options.statusMessage;
        pane.append(statusBanner);

        if (options.onlyPending) {
            const bannerText = pendingEntries.length
                ? `Viser ${pendingEntries.length} ${pendingEntries.length === 1 ? 'post' : 'poster'} som trenger tilsyn (venter på betaling eller avslått).`
                : 'Ingen ventende eller avslåtte betalinger funnet for denne kunden.';
            const banner = node('p', bannerText, 'ps-status');
            banner.setAttribute('role', 'status');
            pane.append(banner);
        }

        const uniqueModules = [];
        const seen = new Set();
        for (const item of history) {
            if (!seen.has(item.module)) {
                seen.add(item.module);
                uniqueModules.push({ key: item.module, label: item.module_label });
            }
        }

        let activeFilter = (options.onlyPending && pendingEntries.length > 0) ? '__pending__' : 'all';
        const listEl = node('ul', undefined, 'pc-history-list');

        const draw = () => {
            listEl.replaceChildren();
            const visible = activeFilter === 'all'
                ? history
                : activeFilter === '__pending__'
                    ? pendingEntries
                    : activeFilter === '__test__'
                        ? testEntries
                        : history.filter(h => h.module === activeFilter);
            for (const entry of visible) {
                const li = node('li', undefined, entry.is_test ? 'pc-history-item is-test' : 'pc-history-item');
                const left = node('div', undefined, 'pc-history-main');
                const titleLine = node('div', undefined, 'pc-history-title');
                titleLine.append(
                    node('span', entry.module_label, 'portal-staff-pill'),
                    node('strong', entry.quantity > 1 ? `${entry.item_name} × ${entry.quantity}` : entry.item_name)
                );
                if (entry.is_test) {
                    titleLine.append(node('span', 'Test-transaksjon', 'ps-badge ps-badge-muted'));
                }
                const subParts = [entry.date_label, entry.payment_method].filter(Boolean);
                left.append(titleLine);
                if (subParts.length) {
                    left.append(node('span', subParts.join(' · '), 'pc-row-meta'));
                }

                const right = node('div', undefined, 'pc-history-right');
                right.append(node('strong', formatNok(entry.amount), 'pc-history-amount'));
                const toneClass = entry.is_test
                    ? 'ps-badge ps-badge-muted'
                    : entry.payment_status_tone === 'ok'
                        ? 'ps-badge ps-badge-ok'
                        : entry.payment_status_tone === 'warn'
                            ? 'ps-badge pc-badge-warn'
                            : entry.payment_status_tone === 'danger'
                                ? 'ps-badge pc-badge-danger'
                                : 'ps-badge ps-badge-muted';
                right.append(node('span', entry.is_test ? 'Test (utelatt)' : entry.payment_status_label, toneClass));

                if (canToggleTest && entry.id && customerId) {
                    const toggleBtn = node(
                        'button',
                        entry.is_test ? 'Fjern testmerke' : 'Merk som test-transaksjon',
                        'pc-history-toggle-btn'
                    );
                    toggleBtn.type = 'button';
                    toggleBtn.dataset.pcToggleTest = entry.id;
                    toggleBtn.addEventListener('click', async () => {
                        toggleBtn.disabled = true;
                        statusBanner.hidden = true;
                        try {
                            const res = await apiPost({
                                action: 'toggle_test_transaction',
                                customer_id: customerId,
                                ledger_id: entry.id,
                                is_test: !entry.is_test
                            });
                            window.PortalTopCustomersFilter?.refresh?.();
                            if (res.detail && typeof options.onDetailUpdated === 'function') {
                                options.onDetailUpdated(res.detail, res.message || '');
                            }
                        } catch (err) {
                            toggleBtn.disabled = false;
                            statusBanner.textContent = err.message || 'Kunne ikke oppdatere transaksjonen.';
                            statusBanner.hidden = false;
                        }
                    });
                    right.append(toggleBtn);
                }

                li.append(left, right);
                listEl.append(li);
            }
        };

        if (uniqueModules.length > 1 || pendingEntries.length > 0 || testEntries.length > 0) {
            const bar = node('div', undefined, 'pc-filter-bar');
            const pills = [{ key: 'all', label: `Alle (${history.length})` }];
            if (pendingEntries.length > 0) {
                pills.push({ key: '__pending__', label: `Trenger tilsyn (${pendingEntries.length})` });
            }
            if (testEntries.length > 0) {
                pills.push({ key: '__test__', label: `Test (${testEntries.length})` });
            }
            if (uniqueModules.length > 1) {
                pills.push(...uniqueModules);
            }
            const buttons = [];
            for (const p of pills) {
                const btn = node('button', p.label, 'ps-tab');
                btn.type = 'button';
                btn.dataset.pcHistoryFilter = p.key;
                btn.classList.toggle('is-active', p.key === activeFilter);
                btn.addEventListener('click', () => {
                    activeFilter = p.key;
                    buttons.forEach(b => b.classList.toggle('is-active', b === btn));
                    draw();
                });
                buttons.push(btn);
                bar.append(btn);
            }
            pane.append(bar);
        }

        draw();
        pane.append(listEl);
    }

    function renderEmailsPane(pane, detail, onEmailsUpdated) {
        pane.replaceChildren();
        if (!detail.permissions?.can_see_email) {
            pane.append(node('p', 'Du trenger tilgang til E-post-modulen for å se og sende bekreftelser på nytt.', 'portal-staff-muted'));
            return;
        }
        const emails = Array.isArray(detail.emails) ? detail.emails : [];
        if (!emails.length) {
            pane.append(node('p', 'Ingen sendte e-poster eller bekreftelser funnet for denne kunden.', 'portal-staff-muted'));
            return;
        }

        const statusBanner = node('p', '', 'ps-status');
        statusBanner.setAttribute('role', 'status');
        pane.append(statusBanner);

        const list = node('ul', undefined, 'pc-email-list');
        for (const email of emails) {
            const li = node('li', undefined, 'pc-email-item');
            const head = node('div', undefined, 'pc-email-head');
            const info = node('div', undefined, 'pc-email-info');
            const titleLine = node('div', undefined, 'pc-history-title');
            titleLine.append(
                node('span', email.module_label, 'portal-staff-pill'),
                node('strong', email.subject)
            );
            const metaLine = [email.to_email, email.sent_at_label, email.template_used].filter(Boolean).join(' · ');
            info.append(titleLine, node('span', metaLine, 'pc-row-meta'));

            const actions = node('div', undefined, 'pc-email-actions');
            const statusClass = email.status === 'sent' || email.status === 'delivered'
                ? 'ps-badge ps-badge-ok'
                : email.status === 'failed' || email.status === 'error'
                    ? 'ps-badge pc-badge-danger'
                    : 'ps-badge pc-badge-warn';
            actions.append(node('span', email.status_label, statusClass));

            if (email.can_resend) {
                const resendBtn = node('button', 'Send på nytt', 'ps-btn');
                resendBtn.type = 'button';
                resendBtn.addEventListener('click', async () => {
                    if (!window.confirm(`Sende «${email.subject}» på nytt til ${email.to_email}?`)) return;
                    resendBtn.disabled = true;
                    statusBanner.textContent = 'Sender e-post på nytt …';
                    try {
                        const saved = await apiPost({
                            action: 'resend_email',
                            customer_id: String(detail.customer.id),
                            email_id: String(email.id),
                            source: email.source || 'log'
                        });
                        statusBanner.textContent = saved.message || 'E-posten er sendt på nytt.';
                        if (Array.isArray(saved.emails)) {
                            detail.emails = saved.emails;
                            onEmailsUpdated(saved.emails);
                        }
                    } catch (error) {
                        statusBanner.textContent = error.message;
                        resendBtn.disabled = false;
                    }
                });
                actions.append(resendBtn);
            }

            head.append(info, actions);
            li.append(head);

            if (email.error_message) {
                li.append(node('p', `Feilmelding: ${email.error_message}`, 'pc-email-error'));
            }
            if (email.preview) {
                const details = node('details', undefined, 'ps-details pc-email-preview');
                details.append(node('summary', 'Vis forhåndsvisning'), node('p', email.preview));
                li.append(details);
            }
            list.append(li);
        }
        pane.append(list);
    }

    async function openCustomer(customerId, options = {}) {
        const workspace = window.PortalWorkspace;
        if (!workspace?.showTemporary) {
            throw new Error('Kundekortet er ikke tilgjengelig.');
        }

        const host = node('div', undefined, 'ps-compact pc-card-modal');
        const opened = workspace.showTemporary(host, 'Kundekort');
        if (!opened) return;

        host.replaceChildren(node('p', 'Henter kundekort …', 'portal-staff-muted'));

        try {
            const initialDetail = await apiGet({ action: 'detail', id: String(customerId) });
            if (!host.isConnected) return;

            const renderCard = (detail, activeTabKey, historyStatusMessage = '') => {
                if (!host.isConnected) return;
                host.replaceChildren();

                // Navigation back to overview
                const topBar = node('div', undefined, 'pc-back-bar');
                const backBtn = node('button',
                    options.returnToOverview ? '← Tilbake til kundesøk' : '← Åpne kundesøk og oversikt',
                    'ps-link-btn');
                backBtn.type = 'button';
                backBtn.addEventListener('click', () => {
                    openOverview(options.returnToOverview || {});
                });
                topBar.append(backBtn);
                host.append(topBar);

                // Header (Ansattprofil style)
                const c = detail.customer || {};
                const headEl = node('div', undefined, 'ps-head');
                const avatar = node('div', initialsOf(c.name), 'ps-avatar');
                avatar.setAttribute('aria-hidden', 'true');
                const headInfo = node('div', undefined, 'ps-head-info');
                headInfo.append(node('h3', c.name || 'Kunde'));
                const sub = [c.email, c.phone].filter(Boolean).join(' · ');
                if (sub) headInfo.append(node('p', sub));

                const badges = node('div', undefined, 'ps-head-badges');
                badges.append(node('span', `LTV ${formatNok(detail.metrics?.ltv)}`, 'ps-badge ps-badge-accent'));
                if (Number(detail.metrics?.orders) > 0) {
                    badges.append(node('span', `${detail.metrics.orders} kjøp`, 'ps-badge'));
                }
                const pendingCount = (detail.history || []).filter(
                    h => !h.is_test && (h.payment_status_tone === 'warn' || h.payment_status_tone === 'danger')
                ).length;
                if (pendingCount > 0) {
                    badges.append(node('span', pendingCount === 1 ? 'Trenger tilsyn' : `Trenger tilsyn (${pendingCount})`, 'ps-badge pc-badge-warn'));
                }
                if (detail.membership) {
                    badges.append(node('span', detail.membership.status_label,
                        detail.membership.is_active ? 'ps-badge ps-badge-ok' : 'ps-badge ps-badge-muted'));
                    if (detail.membership.member_code) {
                        badges.append(node('span', `Medlem ${detail.membership.member_code}`, 'ps-badge ps-badge-muted'));
                    }
                }
                headInfo.append(badges);
                headEl.append(avatar, headInfo);
                host.append(headEl);

                // Tabs (Oversikt, Historikk, E-post og bekreftelser)
                const tabBar = node('div', undefined, 'ps-tabs');
                tabBar.setAttribute('role', 'tablist');
                const overviewPane = node('div', undefined, 'ps-pane');
                const historyPane = node('div', undefined, 'ps-pane');
                const emailsPane = node('div', undefined, 'ps-pane');

                const tabs = [];
                const selectTab = key => {
                    for (const t of tabs) {
                        const active = t.key === key;
                        t.btn.classList.toggle('is-active', active);
                        t.btn.setAttribute('aria-selected', String(active));
                        t.pane.hidden = !active;
                    }
                };
                const addTab = (key, label, paneEl, count = 0) => {
                    const btn = node('button', undefined, 'ps-tab');
                    btn.type = 'button';
                    btn.setAttribute('role', 'tab');
                    btn.dataset.pcTab = key;
                    btn.append(node('span', label));
                    const countBadge = count > 0 ? node('span', String(count), 'ps-tab-count') : null;
                    if (countBadge) btn.append(countBadge);
                    btn.addEventListener('click', () => selectTab(key));
                    tabBar.append(btn);
                    tabs.push({ key, btn, pane: paneEl, countBadge });
                    return btn;
                };

                addTab('overview', 'Oversikt', overviewPane);
                addTab('history', 'Historikk', historyPane, (detail.history || []).length);
                const emailTabBtn = addTab('emails', 'E-post og bekreftelser', emailsPane,
                    detail.permissions?.can_see_email ? (detail.emails || []).length : 0);

                renderOverviewPane(overviewPane, detail);
                renderHistoryPane(historyPane, detail, {
                    onlyPending: Boolean(options.onlyPending) && !historyStatusMessage,
                    statusMessage: historyStatusMessage,
                    onDetailUpdated: (nextDetail, msg) => renderCard(nextDetail, 'history', msg)
                });
                const refreshEmails = () => {
                    renderEmailsPane(emailsPane, detail, nextEmails => {
                        const existingBadge = emailTabBtn.querySelector('.ps-tab-count');
                        if (existingBadge) existingBadge.textContent = String(nextEmails.length);
                        else if (nextEmails.length > 0) emailTabBtn.append(node('span', String(nextEmails.length), 'ps-tab-count'));
                        refreshEmails();
                    });
                };
                refreshEmails();

                host.append(tabBar, overviewPane, historyPane, emailsPane);
                selectTab(activeTabKey);
            };

            const initialTab = ['overview', 'history', 'emails'].includes(options.initialTab)
                ? options.initialTab
                : (options.onlyPending ? 'history' : 'overview');
            renderCard(initialDetail, initialTab);
        } catch (error) {
            if (!host.isConnected) return;
            const retryBtn = node('button', 'Prøv igjen', 'ps-btn');
            retryBtn.type = 'button';
            retryBtn.addEventListener('click', () => openCustomer(customerId, options));
            host.replaceChildren(node('p', error.message, 'ps-status'), retryBtn);
        }
    }

    const paymentMethodLabels = {
        vipps: 'Vipps',
        stripe: 'Kort (Stripe)',
        cash: 'Kontant',
        paypal: 'PayPal',
        klarna: 'Klarna',
        bank: 'Bankoverføring',
        faktura: 'Faktura'
    };

    const formatIsoDate = date => {
        const y = date.getFullYear();
        const m = String(date.getMonth() + 1).padStart(2, '0');
        const d = String(date.getDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
    };

    async function openFilterModal() {
        const workspace = window.PortalWorkspace;
        if (!workspace?.showTemporary) {
            throw new Error('Filtermodalen er ikke tilgjengelig.');
        }

        const state = window.PortalTopCustomersFilter?.getState?.() || { filter: null, availableMethods: [] };
        let availableMethods = Array.isArray(state.availableMethods) ? [...state.availableMethods] : [];
        const current = state.filter || {};

        let selectedPreset = current.preset || '';
        let dateFrom = current.date_from || '';
        let dateTo = current.date_to || '';
        const selectedMethods = new Set(Array.isArray(current.payment_methods) ? current.payment_methods : []);

        const host = node('form', undefined, 'ps-compact ps-form pc-filter-modal');
        const opened = workspace.showTemporary(host, 'Filtrer kundetopp');
        if (!opened) return;

        if (!availableMethods.length) {
            try {
                const top = await apiGet({ action: 'top' });
                if (!host.isConnected) return;
                if (Array.isArray(top.payment_methods)) {
                    availableMethods = top.payment_methods;
                }
            } catch {
                // Continue with date filters even if payment method lookup fails.
            }
        }

        // Period presets
        const periodCard = node('div', undefined, 'ps-card');
        periodCard.append(node('strong', 'Tidsrom'));
        const presetBar = node('div', undefined, 'pc-filter-bar');
        const presets = [
            { key: '', label: 'Alle perioder' },
            { key: '30d', label: 'Siste 30 dager' },
            { key: '90d', label: 'Siste 90 dager' },
            { key: 'ytd', label: 'I år' }
        ];
        const presetButtons = new Map();

        const dateGrid = node('div', undefined, 'ps-grid ps-grid-2');
        const fromLabel = node('label', 'Fra dato', 'ps-field');
        const fromInput = node('input');
        fromInput.type = 'date';
        fromInput.name = 'date_from';
        fromInput.value = dateFrom;
        fromLabel.append(fromInput);

        const toLabel = node('label', 'Til dato', 'ps-field');
        const toInput = node('input');
        toInput.type = 'date';
        toInput.name = 'date_to';
        toInput.value = dateTo;
        toLabel.append(toInput);
        dateGrid.append(fromLabel, toLabel);

        const syncPresetButtons = () => {
            const activeKey = selectedPreset || (!fromInput.value && !toInput.value ? '' : '__custom__');
            for (const [key, btn] of presetButtons.entries()) {
                const isActive = key === activeKey;
                btn.classList.toggle('is-active', isActive);
                btn.setAttribute('aria-pressed', String(isActive));
            }
        };

        for (const preset of presets) {
            const btn = node('button', preset.label, 'ps-tab');
            btn.type = 'button';
            btn.dataset.pcPreset = preset.key;
            btn.addEventListener('click', () => {
                selectedPreset = preset.key;
                const today = new Date();
                if (preset.key === '') {
                    fromInput.value = '';
                    toInput.value = '';
                } else if (preset.key === '30d') {
                    const start = new Date(today.getTime());
                    start.setDate(start.getDate() - 30);
                    fromInput.value = formatIsoDate(start);
                    toInput.value = formatIsoDate(today);
                } else if (preset.key === '90d') {
                    const start = new Date(today.getTime());
                    start.setDate(start.getDate() - 90);
                    fromInput.value = formatIsoDate(start);
                    toInput.value = formatIsoDate(today);
                } else if (preset.key === 'ytd') {
                    fromInput.value = `${today.getFullYear()}-01-01`;
                    toInput.value = formatIsoDate(today);
                }
                syncPresetButtons();
            });
            presetButtons.set(preset.key, btn);
            presetBar.append(btn);
        }

        const onManualDateChange = () => {
            selectedPreset = '';
            syncPresetButtons();
        };
        fromInput.addEventListener('change', onManualDateChange);
        toInput.addEventListener('change', onManualDateChange);
        syncPresetButtons();

        periodCard.append(presetBar, dateGrid);
        host.append(periodCard);

        // Payment methods
        const methodsToShow = [...new Set([...availableMethods, ...selectedMethods])];
        if (methodsToShow.length > 0) {
            const methodCard = node('div', undefined, 'ps-card');
            methodCard.append(node('strong', 'Betalingsmetode'));
            const chips = node('div', undefined, 'ps-chips');
            for (const methodKey of methodsToShow) {
                const label = node('label', undefined, 'ps-chip-toggle');
                const cb = node('input');
                cb.type = 'checkbox';
                cb.name = 'payment_methods';
                cb.value = methodKey;
                cb.checked = selectedMethods.has(methodKey);
                label.classList.toggle('is-active', cb.checked);
                cb.addEventListener('change', () => {
                    if (cb.checked) selectedMethods.add(methodKey);
                    else selectedMethods.delete(methodKey);
                    label.classList.toggle('is-active', cb.checked);
                });
                const textLabel = paymentMethodLabels[methodKey] || (methodKey.charAt(0).toUpperCase() + methodKey.slice(1));
                label.append(cb, document.createTextNode(textLabel));
                chips.append(label);
            }
            methodCard.append(chips);
            host.append(methodCard);
        }

        const statusEl = node('p', '', 'ps-status');
        statusEl.setAttribute('role', 'status');

        const foot = node('div', undefined, 'ps-form-foot');
        const applyBtn = node('button', 'Bruk filter', 'ps-btn ps-btn-primary');
        applyBtn.type = 'submit';
        const resetBtn = node('button', 'Nullstill', 'ps-btn');
        resetBtn.type = 'button';
        resetBtn.addEventListener('click', async () => {
            applyBtn.disabled = true;
            resetBtn.disabled = true;
            statusEl.textContent = 'Nullstiller filter …';
            try {
                await window.PortalTopCustomersFilter?.apply?.(null);
                workspace.close(true);
            } catch (error) {
                statusEl.textContent = error.message || 'Kunne ikke nullstille filteret.';
                applyBtn.disabled = false;
                resetBtn.disabled = false;
            }
        });
        foot.append(applyBtn, resetBtn);
        host.append(statusEl, foot);

        host.addEventListener('submit', async event => {
            event.preventDefault();
            const nextFrom = fromInput.value.trim();
            const nextTo = toInput.value.trim();
            if (nextFrom && nextTo && nextFrom > nextTo) {
                statusEl.textContent = 'Fra-dato kan ikke være etter til-dato.';
                return;
            }
            applyBtn.disabled = true;
            resetBtn.disabled = true;
            statusEl.textContent = 'Oppdaterer kundetopp …';
            try {
                await window.PortalTopCustomersFilter?.apply?.({
                    date_from: nextFrom,
                    date_to: nextTo,
                    preset: selectedPreset,
                    payment_methods: [...selectedMethods]
                });
                workspace.close(true);
            } catch (error) {
                statusEl.textContent = error.message || 'Kunne ikke oppdatere filteret.';
                applyBtn.disabled = false;
                resetBtn.disabled = false;
            }
        });
    }

    window.PortalCustomersLtv = { fetchTop, openOverview, openCustomer, openFilterModal };
})();
