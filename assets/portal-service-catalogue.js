/* Visibility catalogue for the authenticated preview workspace. */
(() => {
    'use strict';

    const endpoint = '/api/portal_service_catalogue.php';
    const modules = [
        ['events', 'Arrangementer'],
        ['rental', 'Utleie'],
        ['membership', 'Medlemskap'],
        ['sales', 'Salgsvarer'],
        ['reservations', 'Timebestilling']
    ];
    const moduleOrder = new Map(modules.map(([key], index) => [key, index]));
    const dateValue = value => {
        const date = new Date(value);
        return Number.isNaN(date.getTime()) ? 0 : date.getTime();
    };

    async function readJson(response) {
        let result;
        try { result = await response.json(); }
        catch { throw new Error('Tjenestene kunne ikke leses. Prøv igjen.'); }
        if (!response.ok || !result?.success) {
            throw new Error(result?.message || 'Tjenestene kunne ikke lastes. Prøv igjen.');
        }
        return result;
    }

    function open() {
        const workspace = window.PortalWorkspace;
        if (!workspace?.showTemporary) return false;

        const host = document.createElement('section');
        host.className = 'psc-catalogue is-loading';
        host.setAttribute('aria-busy', 'true');
        host.innerHTML = `
            <header class="psc-heading">
                <div>
                    <p class="psc-eyebrow">NETTSIDENS INNHOLD</p>
                    <p class="psc-lede">Se hva som vises på nettsiden, og endre synligheten direkte.</p>
                </div>
                <button class="psc-refresh" type="button" data-refresh aria-label="Last tjenestene på nytt">Oppdater</button>
            </header>
            <div class="psc-toolbar">
                <div class="psc-filters" role="group" aria-label="Filtrer etter synlighet">
                    <button type="button" data-filter="all" aria-pressed="true">Alle</button>
                    <button type="button" data-filter="visible" aria-pressed="false">Synlige</button>
                    <button type="button" data-filter="invisible" aria-pressed="false">Ikke synlige</button>
                    <button type="button" data-filter="hidden" aria-pressed="false">Skjulte</button>
                </div>
                <p class="psc-count" data-count aria-live="polite"></p>
            </div>
            <p class="psc-message" role="status" aria-live="polite"></p>
            <p class="psc-error" role="alert"></p>
            <div class="psc-groups" data-groups></div>
        `;
        const groups = host.querySelector('[data-groups]');
        const count = host.querySelector('[data-count]');
        const status = host.querySelector('.psc-message');
        const error = host.querySelector('.psc-error');
        const refreshButton = host.querySelector('[data-refresh]');
        let items = [];
        let csrfToken = '';
        let filter = 'all';
        let pending = 0;
        const pendingIds = new Set();
        let alive = true;
        let readController = null;
        let requestRevision = 0;

        const closeAllowed = () => pending === 0;
        const opened = workspace.showTemporary(host, 'Tjenester', {
            beforeClose: closeAllowed,
            onClose: () => {
                alive = false;
                readController?.abort();
            }
        });
        if (!opened) return false;

        function visibilityOf(item) {
            if (item.visible === true) return 'visible';
            const statusText = String(item.status || '').toLocaleLowerCase('nb');
            return /skjult|gjemt/.test(statusText) ? 'hidden' : 'invisible';
        }

        function updateControls() {
            host.setAttribute('aria-busy', pending > 0 || host.classList.contains('is-loading') ? 'true' : 'false');
            refreshButton.disabled = pending > 0 || host.classList.contains('is-loading');
            host.querySelectorAll('[data-filter]').forEach(button => {
                button.setAttribute('aria-pressed', String(button.dataset.filter === filter));
            });
        }

        function render() {
            if (!alive) return;
            const visibleItems = items.filter(item => filter === 'all' || visibilityOf(item) === filter);
            count.textContent = `${visibleItems.length} av ${items.length} tjenester`;
            groups.replaceChildren();
            if (!visibleItems.length) {
                const empty = document.createElement('p');
                empty.className = 'psc-empty';
                empty.textContent = items.length
                    ? 'Ingen tjenester i denne visningen.'
                    : 'Ingen tjenester er registrert ennå.';
                groups.append(empty);
                return;
            }
            const byModule = new Map();
            for (const item of visibleItems) {
                const key = moduleOrder.has(item.module) ? item.module : 'other';
                if (!byModule.has(key)) byModule.set(key, []);
                byModule.get(key).push(item);
            }
            const orderedKeys = [...byModule.keys()].sort((a, b) => {
                const ai = moduleOrder.has(a) ? moduleOrder.get(a) : modules.length;
                const bi = moduleOrder.has(b) ? moduleOrder.get(b) : modules.length;
                return ai - bi;
            });
            for (const key of orderedKeys) {
                const section = document.createElement('section');
                section.className = 'psc-group';
                const heading = document.createElement('h3');
                heading.textContent = modules.find(([module]) => module === key)?.[1] || 'Andre tjenester';
                section.append(heading);
                const list = document.createElement('div');
                list.className = 'psc-list';
                list.setAttribute('role', 'list');
                byModule.get(key)
                    .sort((a, b) => dateValue(b.created_at) - dateValue(a.created_at))
                    .forEach(item => list.append(createRow(item)));
                section.append(list);
                groups.append(section);
            }
        }

        function createRow(item) {
            const row = document.createElement('article');
            const isVisible = item.visible === true;
            const canEnable = item.can_show === true;
            row.className = `psc-row${isVisible ? ' is-visible' : ''}`;
            row.setAttribute('role', 'listitem');

            const copy = document.createElement('div');
            copy.className = 'psc-copy';
            const titleLine = document.createElement('div');
            titleLine.className = 'psc-title-line';
            const title = document.createElement('h4');
            title.textContent = String(item.name || 'Navnløs tjeneste');
            titleLine.append(title);
            const badge = document.createElement('span');
            badge.className = `psc-state${isVisible ? ' is-on' : ''}`;
            badge.textContent = isVisible ? 'Vises på nettsiden' : 'Vises ikke';
            titleLine.append(badge);
            const meta = document.createElement('p');
            meta.className = 'psc-meta';
            const date = dateValue(item.created_at);
            meta.textContent = [
                String(item.status || (isVisible ? 'Synlig' : 'Ikke synlig')),
                date ? new Intl.DateTimeFormat('nb-NO', {day:'numeric', month:'short', year:'numeric'}).format(date) : ''
            ].filter(Boolean).join(' · ');
            copy.append(titleLine, meta);

            const controls = document.createElement('div');
            controls.className = 'psc-control';
            const toggleLabel = document.createElement('label');
            toggleLabel.className = 'psc-toggle';
            const input = document.createElement('input');
            input.type = 'checkbox';
            input.checked = isVisible;
            input.setAttribute('aria-label', `${isVisible ? 'Skjul' : 'Vis'} ${String(item.name || 'tjenesten')}`);
            const track = document.createElement('span');
            track.className = 'psc-track';
            track.setAttribute('aria-hidden', 'true');
            toggleLabel.append(input, track);
            const reason = document.createElement('p');
            reason.className = 'psc-blocked';
            const blockedReason = String(item.blocked_reason || '').trim();
            const lowerStatus = String(item.status || '').toLocaleLowerCase('nb');
            const expired = /utløpt|utlopt/.test(lowerStatus);
            const outOfStock = /utsolgt|ikke på lager|tomt lager/.test(lowerStatus);
            const nonEnableable = !canEnable || expired || outOfStock;
            const reasonText = expired ? 'Arrangementet har utløpt og kan ikke vises.' :
                outOfStock ? 'Produktet er ikke på lager og kan ikke vises.' :
                blockedReason || (nonEnableable ? 'Denne tjenesten kan ikke vises nå.' : '');
            if (reasonText) {
                reason.textContent = reasonText;
                reason.hidden = false;
            } else {
                reason.hidden = true;
            }
            input.disabled = pendingIds.has(String(item.id)) || (!isVisible && nonEnableable);
            input.addEventListener('change', () => changeVisibility(item, input, row));
            controls.append(toggleLabel);
            row.append(copy, controls, reason);
            return row;
        }

        async function changeVisibility(item, input, row) {
            const nextVisible = input.checked;
            if (pendingIds.has(String(item.id)) || (nextVisible && item.can_show !== true)) {
                input.checked = item.visible === true;
                return;
            }
            const previous = item.visible === true;
            pending++;
            error.textContent = '';
            status.textContent = `Lagrer synligheten for ${String(item.name || 'tjenesten')} …`;
            updateControls();
            const itemKey = String(item.id);
            pendingIds.add(itemKey);
            row.classList.add('is-saving');
            try {
                const response = await fetch(endpoint, {
                    method: 'POST',
                    credentials: 'same-origin',
                    cache: 'no-store',
                    headers: {'Content-Type':'application/json'},
                    body: JSON.stringify({
                        id: item.id,
                        visible: nextVisible,
                        version: item.version,
                        csrf_token: csrfToken
                    })
                });
                const result = await readJson(response);
                if (result.changed) {
                    document.dispatchEvent(new CustomEvent('exp-preview:catalogue-refresh'));
                }
                // Independent saves can complete in either order. Only merge the
                // row this response owns, not its potentially older full snapshot.
                if (Array.isArray(result.items)) {
                    const confirmed = result.items.find(row => String(row.id) === itemKey);
                    items = confirmed ? items.map(row => String(row.id) === itemKey ? confirmed : row)
                        : items.filter(row => String(row.id) !== itemKey);
                }
                csrfToken = result.csrf_token || csrfToken;
                status.textContent = result.changed ? 'Synligheten er oppdatert.' : 'Ingen endring ble gjort.';
                render();
            } catch (requestError) {
                input.checked = previous;
                error.textContent = requestError.message || 'Endringen kunne ikke lagres. Prøv igjen.';
                status.textContent = 'Endringen er ikke bekreftet lagret.';
            } finally {
                pending--;
                if (alive) {
                    pendingIds.delete(itemKey);
                    row.classList.remove('is-saving');
                    updateControls();
                    render();
                }
            }
        }

        async function load() {
            const revision = ++requestRevision;
            readController?.abort();
            readController = new AbortController();
            host.classList.add('is-loading');
            error.textContent = '';
            status.textContent = 'Henter tjenestene …';
            updateControls();
            try {
                const response = await fetch(endpoint, {
                    credentials: 'same-origin',
                    cache: 'no-store',
                    signal: readController.signal
                });
                const result = await readJson(response);
                if (!alive || revision !== requestRevision) return;
                items = Array.isArray(result.items) ? result.items : [];
                csrfToken = result.csrf_token || '';
                status.textContent = '';
                render();
            } catch (loadError) {
                if (!alive || loadError.name === 'AbortError' || revision !== requestRevision) return;
                error.textContent = loadError.message || 'Tjenestene kunne ikke lastes.';
                status.textContent = '';
                groups.replaceChildren();
                const retry = document.createElement('button');
                retry.type = 'button';
                retry.className = 'psc-retry';
                retry.textContent = 'Prøv igjen';
                retry.addEventListener('click', load);
                groups.append(retry);
            } finally {
                if (alive && revision === requestRevision) {
                    host.classList.remove('is-loading');
                    host.setAttribute('aria-busy', pending ? 'true' : 'false');
                    updateControls();
                }
            }
        }

        host.querySelectorAll('[data-filter]').forEach(button => button.addEventListener('click', () => {
            filter = button.dataset.filter;
            error.textContent = '';
            updateControls();
            render();
        }));
        refreshButton.addEventListener('click', load);
        load();
        return true;
    }

    window.PortalServiceCatalogue = {open};
})();
