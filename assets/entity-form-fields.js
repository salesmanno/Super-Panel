(function () {
    'use strict';

    const TYPES = ['text', 'email', 'tel', 'number', 'date', 'textarea', 'select', 'checkbox'];
    const TYPE_LABELS = {
        text: 'Tekst',
        email: 'E-post',
        tel: 'Telefon',
        number: 'Tall',
        date: 'Dato',
        textarea: 'Lang tekst',
        select: 'Nedtrekksvalg',
        checkbox: 'Avkrysning'
    };
    const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[char]));
    const copy = value => JSON.parse(JSON.stringify(value));
    // Preserve stored keys: historical answers can still reference them.
    const postalNames = new Set(['zip', 'postal_code', 'address_zip', 'postnr', 'postnummer']);
    const isPostal = field => postalNames.has(field.field_name);
    const displayLabel = field => isPostal(field) ? 'Postnummer' : (field.field_label || field.field_name);

    const ICON_UP = '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M4 10L8 6L12 10" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    const ICON_DOWN = '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M4 6L8 10L12 6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    const ICON_PENCIL = '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M11.35 2.15a1.5 1.5 0 0 1 2.12 2.12l-7.6 7.6-2.87.75.75-2.87 7.6-7.6Z" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    const ICON_PLUS = '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M8 3.25V12.75M3.25 8H12.75" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
    const ICON_BACK = '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M10 3.5L5.5 8L10 12.5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';

    async function load(entityType, entityId, csrfOnly = false) {
        const params = new URLSearchParams({entity_type: entityType});
        if (entityId !== null && entityId !== undefined && entityId !== '') params.set('entity_id', entityId);
        if (csrfOnly) params.set('csrf_only', '1');
        const response = await fetch(`/api/get_entity_form_fields.php?${params.toString()}`, {credentials: 'same-origin'});
        const result = await response.json();
        if (!response.ok || !result.success) throw new Error(result.message || 'Kunne ikke laste skjemafelt');
        if (result.csrf_token) window.entityFormCsrfToken = result.csrf_token;
        return result;
    }

    function normalize(field, index, strictValidation) {
        let options = field.options;
        if (typeof options === 'string') {
            try { options = JSON.parse(options); } catch (_) {
                if (strictValidation === true) throw new Error(`Feltet «${field.field_label || field.field_name || 'uten navn'}» har ugyldig JSON i innstillingen «options». Verdien er ikke endret.`);
                options = [];
            }
        }
        let validationRules = field.validation_rules;
        if (typeof validationRules === 'string') {
            try { validationRules = JSON.parse(validationRules); } catch (_) {
                if (strictValidation === true) throw new Error(`Feltet «${field.field_label || field.field_name || 'uten navn'}» har ugyldig JSON i innstillingen «validation_rules». Verdien er ikke endret.`);
                validationRules = {};
            }
        }
        return {
            ...field,
            field_name: String(field.field_name || `custom_${index + 1}`),
            field_label: String(field.field_label || ''),
            field_type: String(field.field_type || 'text'),
            is_required: !!Number(field.is_required),
            is_visible: field.is_visible === undefined ? true : !!Number(field.is_visible),
            sort_order: Number.isFinite(Number(field.sort_order)) ? Number(field.sort_order) : index,
            default_value: field.default_value ?? null,
            options: Array.isArray(options) ? options : [],
            validation_rules: validationRules && typeof validationRules === 'object' && !Array.isArray(validationRules) ? validationRules : {}
        };
    }

    function mount(host, options) {
        const instance = {};
        host.entityFieldsInstance = instance;
        const current = () => host.entityFieldsInstance === instance;

        let fields = [];
        let savedFields = [];
        let selectedName = null;
        let viewMode = 'active'; // 'active' | 'available'
        let customDraftOpen = false;
        let customDraft = {label: '', type: 'text', optionsText: '', error: ''};
        let serverRevision = '';
        let presets = [];
        let contactFields = [];
        let busy = false;
        let dirty = false;
        let loading = false;
        let ready = false;
        let refreshRevision = 0;
        let csrfToken = '';
        let registrationType = options.registrationType || '';

        const setStatus = (message, isError) => {
            if (!current()) return;
            const status = host.querySelector('[data-fields-status]');
            if (status) {
                status.textContent = message;
                status.classList.toggle('text-danger', !!isError);
                status.classList.toggle('text-success', !!message && !isError);
            }
        };

        const isDisabledEvent = () => options.entityType === 'event' && registrationType === 'none';
        const isLockedIdentity = fieldName => options.entityType === 'event' && ['first_name', 'last_name'].includes(fieldName);
        const canonicalPostal = () => options.entityType === 'event' ? 'zip' : 'postal_code';

        host.innerHTML = `<section class="entity-fields-editor${options.rentalLayout === true ? ' entity-fields-editor-rental' : ''}${options.eventLayout === true ? ' entity-fields-editor-event' : ''}" aria-label="Skjemafelt">
            <div class="entity-fields-head">
                <div>
                    <span class="entity-fields-kicker">Kundeopplysninger</span>
                    <h6 class="mb-1">Skjemafelt</h6>
                    <p class="small text-muted mb-0">Velg aktive felt, rekkefølge og krav — lagre samlet.</p>
                </div>
                <div class="entity-fields-presets">
                    <label class="visually-hidden" for="${host.id}-preset">Forhåndsoppsett</label>
                    <select class="form-select form-select-sm" id="${host.id}-preset" data-preset disabled><option value="">Forhåndsoppsett</option></select>
                    <button type="button" class="btn btn-sm btn-outline-secondary" data-apply-preset disabled>Bruk</button>
                </div>
            </div>
            <div data-fields-notice class="alert alert-info py-2 small mb-3" hidden></div>
            <div data-fields-stage aria-live="polite">
                <div class="entity-fields-loading"><span class="entity-skeleton"></span><span class="entity-skeleton"></span><span class="entity-skeleton"></span></div>
            </div>
            <div class="entity-fields-actions d-flex flex-wrap align-items-center gap-2 mt-3">
                <button type="button" class="btn btn-sm btn-outline-secondary" data-back-active hidden>Tilbake</button>
                <button type="button" class="btn btn-sm btn-primary ms-auto" data-confirm-available hidden>Bekreft endringer</button>
                <button type="button" class="btn btn-sm btn-primary ms-auto" data-save disabled>${options.createMode ? 'Behold feltendringer' : 'Lagre endringer'}</button>
                <span class="small" data-fields-status role="status" aria-live="polite"></span>
            </div>
        </section>`;

        const syncSortOrder = () => {
            fields.forEach((item, index) => { item.sort_order = index; });
        };

        const getPrimaryPostal = list => {
            const canonical = canonicalPostal();
            return list.find(field => field.is_visible && field.field_name === canonical)
                || list.find(field => field.is_visible)
                || list.find(field => field.field_name === canonical)
                || list[0]
                || null;
        };

        const getVisibleActiveFields = () => {
            const postalVisible = fields.filter(field => field.is_visible && isPostal(field));
            const primaryVisiblePostal = getPrimaryPostal(postalVisible);
            const result = [];
            for (const field of fields) {
                if (!field.is_visible) continue;
                if (isPostal(field) && primaryVisiblePostal && field.field_name !== primaryVisiblePostal.field_name) continue;
                result.push(field);
            }
            return {visible: result, postalVisibleCount: postalVisible.length};
        };

        const getAvailableFields = () => {
            const hasVisiblePostal = fields.some(field => field.is_visible && isPostal(field));
            const savedNames = new Set(savedFields.map(field => field.field_name));
            const available = [];
            const seen = new Set();

            // 1. Existing hidden/removed fields in current fields array
            const hiddenPostals = fields.filter(field => !field.is_visible && isPostal(field));
            const chosenHiddenPostal = !hasVisiblePostal && hiddenPostals.length ? getPrimaryPostal(hiddenPostals) : null;

            for (const field of fields) {
                if (field.is_visible) continue;
                if (isPostal(field)) {
                    if (hasVisiblePostal) continue;
                    if (chosenHiddenPostal && field.field_name !== chosenHiddenPostal.field_name) continue;
                }
                seen.add(field.field_name);
                const origin = field._newly_created
                    ? 'Nytt felt'
                    : (savedNames.has(field.field_name) ? 'Fjernet' : 'Tilgjengelig');
                available.push({field, origin, fromFields: true});
            }

            // 2. Standard contact/preset definitions not yet present in fields
            const defaultsPool = [...contactFields, ...(presets[0]?.fields || [])];
            for (const def of defaultsPool) {
                if (!def || !def.field_name) continue;
                if (seen.has(def.field_name)) continue;
                if (fields.some(field => field.field_name === def.field_name)) continue;
                if (isPostal(def)) {
                    if (hasVisiblePostal || chosenHiddenPostal) continue;
                    if (available.some(entry => isPostal(entry.field))) continue;
                }
                seen.add(def.field_name);
                available.push({
                    field: normalize({...def, is_visible: false, is_required: false}, fields.length),
                    origin: 'Standardfelt',
                    fromFields: false
                });
            }

            return available;
        };

        const confirmClose = () => {
            if (busy || loading) return false;
            if (dirty && !window.confirm('Du har ulagrede feltendringer. Vil du forkaste dem?')) return false;
            if (dirty) fields = copy(savedFields);
            dirty = false;
            selectedName = null;
            viewMode = 'active';
            customDraftOpen = false;
            customDraft = {label: '', type: 'text', optionsText: '', error: ''};
            render();
            return true;
        };

        const moveVisibleField = (fieldName, direction) => {
            if (busy || loading || isDisabledEvent()) return;
            const {visible} = getVisibleActiveFields();
            const pos = visible.findIndex(field => field.field_name === fieldName);
            const targetPos = pos + direction;
            if (pos < 0 || targetPos < 0 || targetPos >= visible.length) return;
            const fromIndex = fields.indexOf(visible[pos]);
            const toIndex = fields.indexOf(visible[targetPos]);
            if (fromIndex < 0 || toIndex < 0) return;
            [fields[fromIndex], fields[toIndex]] = [fields[toIndex], fields[fromIndex]];
            syncSortOrder();
            dirty = true;
            render();
            const nextBtn = host.querySelector(`[data-move-active="${direction}"][data-field-name="${CSS.escape(fieldName)}"]`)
                || host.querySelector(`[data-move-active="${-direction}"][data-field-name="${CSS.escape(fieldName)}"]`)
                || host.querySelector(`[data-edit-field="${CSS.escape(fieldName)}"]`);
            nextBtn?.focus({preventScroll: true});
        };

        const removeActiveField = fieldName => {
            if (busy || loading || isDisabledEvent() || isLockedIdentity(fieldName)) return;
            const target = fields.find(field => field.field_name === fieldName);
            if (!target) return;
            target.is_visible = false;
            target.is_required = false;
            if (isPostal(target)) {
                for (const sibling of fields) {
                    if (isPostal(sibling)) {
                        sibling.is_visible = false;
                        sibling.is_required = false;
                    }
                }
            }
            if (selectedName === fieldName) selectedName = null;
            dirty = true;
            render();
        };

        const addAvailableField = entry => {
            if (busy || loading || isDisabledEvent()) return;
            let field = fields.find(item => item.field_name === entry.field.field_name);
            if (!field) {
                field = normalize({...entry.field, is_visible: true, is_required: false}, fields.length);
                fields.push(field);
            } else {
                // Move to the end of active fields
                const idx = fields.indexOf(field);
                if (idx >= 0) fields.splice(idx, 1);
                field.is_visible = true;
                fields.push(field);
            }
            if (isPostal(field)) {
                for (const sibling of fields) {
                    if (isPostal(sibling) && sibling !== field) {
                        sibling.is_visible = false;
                        sibling.is_required = false;
                    }
                }
            }
            syncSortOrder();
            dirty = true;
            render();
        };

        const buildDetailPanel = (field) => {
            const rental = options.entityType === 'rental_object';
            const lockedIdentity = isLockedIdentity(field.field_name);
            const postalFields = fields.filter(isPostal);
            const row = document.createElement('article');
            row.className = 'entity-field-row ef-detail-panel';
            row.dataset.detailField = field.field_name;
            const typeOptions = TYPES.map(type => `<option value="${type}" ${field.field_type === type ? 'selected' : ''}>${TYPE_LABELS[type]}</option>`).join('');
            const unknownType = TYPES.includes(field.field_type) ? '' : `<option value="${esc(field.field_type)}" selected>Eksisterende (${esc(field.field_type)})</option>`;
            const rules = field.validation_rules || {};
            const maxLength = rules.max_length ?? rules.maxLength ?? '';
            const minLength = rules.min_length ?? rules.minLength ?? '';

            row.innerHTML = `<div class="ef-detail-grid">
                    <label class="entity-field-label">Feltnavn
                        <input class="form-control form-control-sm" data-prop="field_label" value="${esc(field.field_label)}">
                    </label>
                    <label class="entity-field-type">Felttype
                        <select class="form-select form-select-sm" data-prop="field_type">${unknownType}${typeOptions}</select>
                    </label>
                    <div class="ef-detail-done">
                        <button type="button" class="btn btn-sm btn-outline-secondary" data-close-field>Ferdig</button>
                    </div>
                </div>
                <details class="ef-advanced-details mt-2"${field.field_type === 'select' ? ' open' : ''}>
                    <summary class="small">Avanserte innstillinger</summary>
                    <div class="entity-field-advanced">
                        <label>Standardverdi<input class="form-control form-control-sm" data-prop="default_value" value="${esc(field.default_value ?? '')}"></label>
                        <label class="entity-options">Valg (ett per linje)<textarea class="form-control form-control-sm" data-options rows="2">${esc((field.options || []).join('\n'))}</textarea></label>
                        <label>Min<input class="form-control form-control-sm" data-rule="min" value="${esc(rules.min ?? '')}" inputmode="decimal"></label>
                        <label>Maks<input class="form-control form-control-sm" data-rule="max" value="${esc(rules.max ?? '')}" inputmode="decimal"></label>
                        <label>Min. lengde<input class="form-control form-control-sm" data-rule="min_length" value="${esc(minLength)}" inputmode="numeric"></label>
                        <label>Maks. lengde<input class="form-control form-control-sm" data-rule="max_length" value="${esc(maxLength)}" inputmode="numeric"></label>
                        <label>Mønster<input class="form-control form-control-sm" data-rule="pattern" maxlength="256" value="${esc(rules.pattern ?? '')}" placeholder="f.eks. [A-Z]+"></label>
                    </div>
                </details>
                ${rental && field._invalid_validation_rules_hash ? `<div class="alert alert-warning py-2 small mt-2 mb-0">
                    <label class="d-flex align-items-start gap-2"><input type="checkbox" data-repair-email ${field._repair_invalid_validation_rules ? 'checked' : ''}>
                    Erstatt den ugyldige regelen med standard e-postvalidering ved lagring.</label>
                    <span class="d-block mt-1">Dette gjelder bare E-post på dette utleieobjektet. Den gamle regelen beholdes til du bekrefter og lagrer.</span>
                </div>` : ''}`;

            row.querySelector('[data-close-field]')?.addEventListener('click', () => {
                if (busy || loading) return;
                selectedName = null;
                render();
            });

            row.querySelector('[data-repair-email]')?.addEventListener('change', event => {
                if (busy || loading) return;
                field._repair_invalid_validation_rules = event.currentTarget.checked;
                if (event.currentTarget.checked) field.validation_rules = {};
                dirty = true;
                render();
            });

            row.querySelectorAll('[data-prop]').forEach(control => {
                const syncProp = () => {
                    if (busy) return;
                    const key = control.dataset.prop;
                    field[key] = control.type === 'checkbox' ? control.checked : control.value;
                    dirty = true;
                    if (key === 'field_label') {
                        const nameEl = host.querySelector(`[data-field-row="${CSS.escape(field.field_name)}"] .ef-name`);
                        if (nameEl) nameEl.textContent = displayLabel(field);
                    }
                    if (key === 'field_type') {
                        const typeEl = host.querySelector(`[data-field-row="${CSS.escape(field.field_name)}"] .ef-type-tag`);
                        if (typeEl) typeEl.textContent = TYPE_LABELS[field.field_type] || field.field_type;
                    }
                };
                control.addEventListener('input', syncProp);
                control.addEventListener('change', syncProp);
            });

            if (isPostal(field) && (postalFields.length > 1 || field.field_label.toLowerCase() === 'postboks')) {
                const cleanup = document.createElement('aside');
                cleanup.className = 'entity-postal-cleanup';
                const help = document.createElement('p');
                help.textContent = 'Velg ett postnummerfelt. Andre varianter skjules ved lagring; tidligere svar beholdes. Postboks er ikke det samme som postnummer.';
                const choice = document.createElement('select');
                choice.className = 'form-select form-select-sm';
                choice.setAttribute('aria-label', 'Postnummerfelt som skal brukes');
                for (const candidate of postalFields) {
                    const option = document.createElement('option');
                    option.value = candidate.field_name;
                    option.textContent = `${candidate.field_label} (${candidate.field_name})`;
                    option.selected = candidate.field_name === field.field_name;
                    choice.append(option);
                }
                const use = document.createElement('button');
                use.type = 'button';
                use.className = 'btn btn-sm btn-outline-primary';
                use.dataset.postalCleanup = '';
                use.textContent = 'Bruk bare dette postnummerfeltet';
                use.addEventListener('click', () => {
                    if (busy || loading) return;
                    const chosen = postalFields.find(candidate => candidate.field_name === choice.value);
                    if (!chosen) return;
                    const required = postalFields.some(candidate => candidate.is_visible && candidate.is_required);
                    postalFields.forEach(candidate => {
                        candidate.is_visible = candidate === chosen;
                        candidate.is_required = candidate === chosen && required;
                    });
                    chosen.field_label = 'Postnummer';
                    selectedName = chosen.field_name;
                    dirty = true;
                    render();
                    setStatus('Postnummerfelt valgt. Lagre endringene for å ta det i bruk.', false);
                });
                cleanup.append(help, choice, use);
                row.querySelector('.ef-detail-grid').after(cleanup);
            }

            row.querySelector('[data-options]')?.addEventListener('input', event => {
                if (busy) return;
                field.options = event.currentTarget.value.split('\n').map(item => item.trim()).filter(Boolean);
                dirty = true;
            });

            row.querySelectorAll('[data-rule]').forEach(control => control.addEventListener('input', () => {
                if (busy) return;
                const key = control.dataset.rule;
                const aliases = key === 'min_length' ? ['minLength'] : key === 'max_length' ? ['maxLength'] : [];
                aliases.forEach(alias => delete field.validation_rules[alias]);
                if (control.value === '') delete field.validation_rules[key];
                else field.validation_rules[key] = ['max_length', 'min_length'].includes(key) ? Number(control.value) : control.value;
                dirty = true;
            }));

            return row;
        };

        const renderActiveView = (stage) => {
            const {visible, postalVisibleCount} = getVisibleActiveFields();
            const disabledEvent = isDisabledEvent();

            const bar = document.createElement('div');
            bar.className = 'ef-subhead';
            bar.innerHTML = `<div class="ef-subhead-info">
                    <span class="ef-subhead-title">Aktive felt <span class="ef-count">${visible.length}</span></span>
                    <span class="ef-subhead-hint">Rekkefølgen bestemmer skjemaet kunden ser.</span>
                </div>
                <button type="button" class="btn btn-sm ef-new-field-btn" data-add data-open-available ${disabledEvent || busy || loading ? 'disabled' : ''}>
                    ${ICON_PLUS}<span>Nytt felt</span>
                </button>`;
            bar.querySelector('[data-open-available]').addEventListener('click', () => {
                if (busy || loading || isDisabledEvent()) return;
                selectedName = null;
                viewMode = 'available';
                customDraftOpen = false;
                customDraft = {label: '', type: 'text', optionsText: '', error: ''};
                render();
            });
            stage.append(bar);

            if (disabledEvent) {
                const empty = document.createElement('div');
                empty.className = 'entity-fields-empty';
                empty.textContent = 'Arrangementet har ingen påmelding, så ingen skjemafelt vises.';
                stage.append(empty);
                return;
            }

            if (!visible.length) {
                const empty = document.createElement('div');
                empty.className = 'entity-fields-empty';
                empty.textContent = 'Ingen aktive felt ennå. Klikk «+ Nytt felt» for å legge til.';
                stage.append(empty);
                return;
            }

            const listEl = document.createElement('div');
            listEl.className = 'ef-list';
            listEl.dataset.activeList = '';

            visible.forEach((field, visibleIndex) => {
                const locked = isLockedIdentity(field.field_name);
                const isFirst = visibleIndex === 0;
                const isLast = visibleIndex === visible.length - 1;
                const isEditing = selectedName === field.field_name;

                const itemWrap = document.createElement('div');
                itemWrap.className = `ef-item${isEditing ? ' is-editing' : ''}`;

                const row = document.createElement('div');
                row.className = 'ef-row';
                row.dataset.fieldRow = field.field_name;

                // Vertical arrow column (no up on top, no down on bottom)
                const orderCol = document.createElement('div');
                orderCol.className = 'ef-order';
                if (!isFirst) {
                    const up = document.createElement('button');
                    up.type = 'button';
                    up.className = 'ef-order-btn';
                    up.dataset.moveActive = '-1';
                    up.dataset.fieldName = field.field_name;
                    up.setAttribute('aria-label', `Flytt ${displayLabel(field)} opp`);
                    up.innerHTML = ICON_UP;
                    up.disabled = busy;
                    up.addEventListener('click', () => moveVisibleField(field.field_name, -1));
                    orderCol.append(up);
                }
                if (!isLast) {
                    const down = document.createElement('button');
                    down.type = 'button';
                    down.className = 'ef-order-btn';
                    down.dataset.moveActive = '1';
                    down.dataset.fieldName = field.field_name;
                    down.setAttribute('aria-label', `Flytt ${displayLabel(field)} ned`);
                    down.innerHTML = ICON_DOWN;
                    down.disabled = busy;
                    down.addEventListener('click', () => moveVisibleField(field.field_name, 1));
                    orderCol.append(down);
                }

                // Field info
                const info = document.createElement('div');
                info.className = 'ef-info';
                const nameSpan = document.createElement('span');
                nameSpan.className = 'ef-name';
                nameSpan.textContent = displayLabel(field);
                const meta = document.createElement('span');
                meta.className = 'ef-meta';
                const statusPill = document.createElement('span');
                statusPill.className = `ef-status ${field.is_required ? 'is-required' : 'is-optional'}`;
                statusPill.textContent = field.is_required ? 'Påkrevd' : 'Valgfritt';
                const typeTag = document.createElement('span');
                typeTag.className = 'ef-type-tag';
                typeTag.textContent = TYPE_LABELS[field.field_type] || field.field_type;
                meta.append(statusPill, typeTag);
                info.append(nameSpan, meta);

                if (isPostal(field) && postalVisibleCount > 1) {
                    const hint = document.createElement('span');
                    hint.className = 'entity-postal-hint';
                    hint.textContent = 'Flere postnummerfelt · klikk rediger';
                    info.append(hint);
                }

                // Right controls: Påkrevd switch, Pencil edit, Fjern
                const controls = document.createElement('div');
                controls.className = 'ef-controls';

                const reqLabel = document.createElement('label');
                reqLabel.className = `ef-switch${locked ? ' is-locked' : ''}`;
                const reqInput = document.createElement('input');
                reqInput.type = 'checkbox';
                reqInput.setAttribute('role', 'switch');
                reqInput.dataset.requiredToggle = field.field_name;
                reqInput.checked = !!field.is_required;
                reqInput.disabled = busy || locked;
                reqInput.setAttribute('aria-label', `Gjør ${displayLabel(field)} påkrevd`);
                reqInput.addEventListener('change', () => {
                    if (busy || locked) return;
                    field.is_required = reqInput.checked;
                    dirty = true;
                    render();
                });
                const track = document.createElement('span');
                track.className = 'ef-switch-track';
                track.setAttribute('aria-hidden', 'true');
                const reqText = document.createElement('span');
                reqText.className = 'ef-switch-label';
                reqText.textContent = 'Påkrevd';
                reqLabel.append(reqInput, track, reqText);

                const editBtn = document.createElement('button');
                editBtn.type = 'button';
                editBtn.className = `ef-icon-btn${isEditing ? ' is-active' : ''}`;
                editBtn.dataset.editField = field.field_name;
                editBtn.setAttribute('aria-expanded', String(isEditing));
                editBtn.setAttribute('aria-label', `Rediger ${displayLabel(field)}`);
                editBtn.title = 'Rediger detaljer';
                editBtn.innerHTML = ICON_PENCIL;
                editBtn.disabled = busy;
                editBtn.addEventListener('click', () => {
                    if (busy || loading) return;
                    selectedName = selectedName === field.field_name ? null : field.field_name;
                    render();
                    if (selectedName === field.field_name) {
                        host.querySelector(`[data-detail-field="${CSS.escape(field.field_name)}"] [data-prop="field_label"]`)?.focus();
                    }
                });

                const removeBtn = document.createElement('button');
                removeBtn.type = 'button';
                removeBtn.className = 'ef-remove-btn';
                removeBtn.dataset.removeActive = field.field_name;
                removeBtn.textContent = 'Fjern';
                removeBtn.disabled = busy || locked;
                if (locked) removeBtn.title = 'Fornavn og etternavn er alltid aktive på arrangementer';
                removeBtn.addEventListener('click', () => removeActiveField(field.field_name));

                controls.append(reqLabel, editBtn, removeBtn);
                row.append(orderCol, info, controls);
                itemWrap.append(row);

                if (isEditing) {
                    itemWrap.append(buildDetailPanel(field));
                }
                listEl.append(itemWrap);
            });

            stage.append(listEl);
        };

        const renderAvailableView = (stage) => {
            const available = getAvailableFields();

            const bar = document.createElement('div');
            bar.className = 'ef-subhead ef-subhead--available';
            bar.innerHTML = `<div class="ef-subhead-left">
                    <button type="button" class="ef-back-pill" data-back-header aria-label="Tilbake til aktive felt">${ICON_BACK}<span>Aktive felt</span></button>
                    <div class="ef-subhead-info">
                        <span class="ef-subhead-title">Tilgjengelige felt</span>
                        <span class="ef-subhead-hint">Klikk + for å flytte feltet til aktivlisten.</span>
                    </div>
                </div>`;
            bar.querySelector('[data-back-header]').addEventListener('click', () => {
                if (busy || loading) return;
                viewMode = 'active';
                customDraftOpen = false;
                render();
            });
            stage.append(bar);

            const listEl = document.createElement('div');
            listEl.className = 'ef-list ef-list--available';
            listEl.dataset.availableList = '';

            if (!available.length) {
                const empty = document.createElement('div');
                empty.className = 'entity-fields-empty ef-empty-compact';
                empty.textContent = 'Alle standardfelt er allerede lagt til i aktivlisten.';
                listEl.append(empty);
            } else {
                available.forEach(entry => {
                    const row = document.createElement('div');
                    row.className = 'ef-row ef-row--available';
                    row.dataset.availableRow = entry.field.field_name;

                    const info = document.createElement('div');
                    info.className = 'ef-info';
                    const nameSpan = document.createElement('span');
                    nameSpan.className = 'ef-name';
                    nameSpan.textContent = displayLabel(entry.field);
                    const meta = document.createElement('span');
                    meta.className = 'ef-meta';
                    const typeTag = document.createElement('span');
                    typeTag.className = 'ef-type-tag';
                    typeTag.textContent = TYPE_LABELS[entry.field.field_type] || entry.field.field_type;
                    const originTag = document.createElement('span');
                    originTag.className = 'ef-origin-tag';
                    originTag.textContent = entry.origin;
                    meta.append(typeTag, originTag);
                    info.append(nameSpan, meta);

                    const addBtn = document.createElement('button');
                    addBtn.type = 'button';
                    addBtn.className = 'ef-add-btn';
                    addBtn.dataset.addAvailable = entry.field.field_name;
                    addBtn.setAttribute('aria-label', `Legg til ${displayLabel(entry.field)}`);
                    addBtn.title = 'Legg til i aktivlisten';
                    addBtn.innerHTML = ICON_PLUS;
                    addBtn.disabled = busy;
                    addBtn.addEventListener('click', () => addAvailableField(entry));

                    row.append(info, addBtn);
                    listEl.append(row);
                });
            }

            // Dashed skeleton box at bottom of available list
            const customBox = document.createElement('div');
            customBox.className = `ef-custom-box${customDraftOpen ? ' is-open' : ''}`;
            if (!customDraftOpen) {
                const trigger = document.createElement('button');
                trigger.type = 'button';
                trigger.className = 'ef-custom-trigger';
                trigger.dataset.openCustomInline = '';
                trigger.disabled = busy;
                trigger.innerHTML = `${ICON_PLUS}<span>Legg til annet skjemafelt</span>`;
                trigger.addEventListener('click', () => {
                    if (busy || loading) return;
                    customDraftOpen = true;
                    customDraft = {label: '', type: 'text', optionsText: '', error: ''};
                    render();
                    host.querySelector('[data-custom-label]')?.focus();
                });
                customBox.append(trigger);
            } else {
                const typeOpts = TYPES.map(type => `<option value="${type}" ${customDraft.type === type ? 'selected' : ''}>${TYPE_LABELS[type]}</option>`).join('');
                customBox.innerHTML = `<div class="ef-custom-form">
                        <div class="ef-custom-fields">
                            <label class="entity-field-label">Feltnavn
                                <input type="text" class="form-control form-control-sm" data-custom-label value="${esc(customDraft.label)}" placeholder="F.eks. Allergier eller Bedriftsnavn">
                            </label>
                            <label class="entity-field-type">Felttype
                                <select class="form-select form-select-sm" data-custom-type>${typeOpts}</select>
                            </label>
                        </div>
                        <div class="ef-custom-options-wrap"${customDraft.type === 'select' ? '' : ' hidden'}>
                            <label class="entity-field-label">Valg (ett per linje)
                                <textarea class="form-control form-control-sm" rows="2" data-custom-options placeholder="Alternativ 1&#10;Alternativ 2">${esc(customDraft.optionsText)}</textarea>
                            </label>
                        </div>
                        <div class="ef-custom-error small text-danger"${customDraft.error ? '' : ' hidden'}>${esc(customDraft.error)}</div>
                        <div class="ef-custom-actions">
                            <button type="button" class="btn btn-sm btn-outline-secondary" data-custom-cancel>Avbryt</button>
                            <button type="button" class="btn btn-sm btn-primary" data-custom-ok>OK</button>
                        </div>
                    </div>`;

                const labelInput = customBox.querySelector('[data-custom-label]');
                const typeSelect = customBox.querySelector('[data-custom-type]');
                const optionsWrap = customBox.querySelector('.ef-custom-options-wrap');
                const optionsInput = customBox.querySelector('[data-custom-options]');
                const errBox = customBox.querySelector('.ef-custom-error');

                const submitCustom = () => {
                    if (busy || loading) return;
                    const trimmed = labelInput.value.trim();
                    if (!trimmed) {
                        customDraft.error = 'Skriv inn et navn for det nye feltet.';
                        errBox.textContent = customDraft.error;
                        errBox.hidden = false;
                        labelInput.focus();
                        return;
                    }
                    const chosenType = typeSelect.value || 'text';
                    const parsedOptions = chosenType === 'select'
                        ? optionsInput.value.split('\n').map(item => item.trim()).filter(Boolean)
                        : [];
                    const newField = normalize({
                        field_name: `custom_${Date.now()}_${fields.length}`,
                        field_label: trimmed,
                        field_type: chosenType,
                        is_visible: false,
                        is_required: false,
                        options: parsedOptions,
                        _newly_created: true
                    }, fields.length);
                    fields.push(newField);
                    syncSortOrder();
                    dirty = true;
                    customDraftOpen = false;
                    customDraft = {label: '', type: 'text', optionsText: '', error: ''};
                    render();
                    host.querySelector(`[data-add-available="${CSS.escape(newField.field_name)}"]`)?.focus({preventScroll: true});
                };

                labelInput.addEventListener('input', () => {
                    customDraft.label = labelInput.value;
                    if (customDraft.error) {
                        customDraft.error = '';
                        errBox.hidden = true;
                    }
                });
                labelInput.addEventListener('keydown', event => {
                    if (event.key === 'Enter') {
                        event.preventDefault();
                        submitCustom();
                    } else if (event.key === 'Escape') {
                        customDraftOpen = false;
                        render();
                    }
                });
                typeSelect.addEventListener('change', () => {
                    customDraft.type = typeSelect.value;
                    optionsWrap.hidden = customDraft.type !== 'select';
                });
                optionsInput.addEventListener('input', () => {
                    customDraft.optionsText = optionsInput.value;
                });
                customBox.querySelector('[data-custom-cancel]').addEventListener('click', () => {
                    customDraftOpen = false;
                    customDraft = {label: '', type: 'text', optionsText: '', error: ''};
                    render();
                });
                customBox.querySelector('[data-custom-ok]').addEventListener('click', submitCustom);
            }

            listEl.append(customBox);
            stage.append(listEl);
        };

        const render = () => {
            if (!current()) return;
            if (options.entityType === 'event' && registrationType !== 'none') {
                fields.forEach(field => {
                    if (['first_name', 'last_name'].includes(field.field_name)) {
                        field.is_visible = true;
                        field.is_required = true;
                    }
                });
            }

            const rental = options.entityType === 'rental_object';
            const brokenEmail = rental && fields.find(field => field._invalid_validation_rules_hash);
            const notice = host.querySelector('[data-fields-notice]');
            if (isDisabledEvent()) {
                notice.hidden = false;
                notice.textContent = 'Dette arrangementet har ingen påmelding. Skjemafelt kan ikke legges til.';
            } else if (brokenEmail) {
                notice.hidden = false;
                notice.textContent = 'E-postfeltet har en ugyldig eldre valideringsregel. Trykk på blyanten ved E-post og bekreft erstatning med standard e-postvalidering før du lagrer. Ingen regel endres ved åpning.';
            } else {
                notice.hidden = true;
                notice.textContent = '';
            }

            const stage = host.querySelector('[data-fields-stage]');
            stage.replaceChildren();

            if (viewMode === 'available' && !isDisabledEvent()) {
                renderAvailableView(stage);
            } else {
                viewMode = 'active';
                renderActiveView(stage);
            }

            const backBtn = host.querySelector('[data-back-active]');
            const confirmAvailBtn = host.querySelector('[data-confirm-available]');
            const saveBtn = host.querySelector('[data-save]');
            const inAvailable = viewMode === 'available';

            if (backBtn) {
                backBtn.hidden = !inAvailable;
                backBtn.disabled = busy || loading;
            }
            if (confirmAvailBtn) {
                confirmAvailBtn.hidden = !inAvailable;
                confirmAvailBtn.disabled = busy || loading || !ready || isDisabledEvent();
            }
            if (saveBtn) {
                saveBtn.hidden = inAvailable;
                saveBtn.disabled = busy || loading || !ready || isDisabledEvent();
            }
        };

        const applyPreset = () => {
            if (busy || loading) return;
            const key = host.querySelector('[data-preset]').value;
            const preset = presets.find(item => String(item.key) === key);
            if (!preset) return;
            if (fields.length && !window.confirm('Dette erstatter dagens feltoppsett. Innsendte svar beholdes. Vil du fortsette?')) return;
            const brokenEmail = fields.find(field => field._invalid_validation_rules_hash);
            fields = (preset.fields || []).map((field, index) => normalize(field, index));
            // Applying a preset must never implicitly repair an existing bad
            // rule or discard the fingerprint required for a scoped repair.
            if (brokenEmail) {
                const email = fields.find(field => field.field_name === brokenEmail.field_name);
                if (email) {
                    email._invalid_validation_rules_hash = brokenEmail._invalid_validation_rules_hash;
                    email._repair_invalid_validation_rules = !!brokenEmail._repair_invalid_validation_rules;
                } else fields.push(brokenEmail);
            }
            selectedName = null;
            viewMode = 'active';
            syncSortOrder();
            dirty = true;
            render();
            setStatus(`Forhåndsoppsettet «${preset.label}» er lagt inn.`, false);
        };

        host.querySelector('[data-apply-preset]').addEventListener('click', applyPreset);
        host.querySelector('[data-back-active]').addEventListener('click', () => {
            if (busy || loading) return;
            viewMode = 'active';
            customDraftOpen = false;
            render();
        });
        host.querySelector('[data-confirm-available]').addEventListener('click', async () => {
            if (busy || loading) return;
            const ok = await save();
            if (ok && current()) {
                viewMode = 'active';
                customDraftOpen = false;
                render();
            }
        });

        const presetSelect = host.querySelector('[data-preset]');

        async function refresh() {
            if (!current() || busy || (dirty && !confirmClose())) return false;
            const revision = ++refreshRevision;
            loading = true;
            ready = false;
            host.querySelector('[data-preset]').disabled = true;
            host.querySelector('[data-apply-preset]').disabled = true;
            const saveButton = host.querySelector('[data-save]');
            if (saveButton) saveButton.disabled = true;
            host.querySelector('[data-fields-stage]').innerHTML = '<div class="entity-fields-loading"><span class="entity-skeleton"></span><span class="entity-skeleton"></span><span class="entity-skeleton"></span></div>';
            try {
                const result = await load(options.entityType, options.entityId);
                if (revision !== refreshRevision || !current()) return result;
                csrfToken = result.csrf_token || window.entityFormCsrfToken || '';
                serverRevision = result.revision || '';
                selectedName = null;
                viewMode = 'active';
                customDraftOpen = false;
                if (!options.createMode && result.registration_type) registrationType = result.registration_type;
                fields = (result.fields || [])
                    .map((field, index) => normalize(field, index, !!(options.strictRentalValidation || options.strictEventValidation)))
                    .sort((a, b) => a.sort_order - b.sort_order);
                presets = result.presets || [];
                contactFields = result.contact_fields || [];
                host.querySelector('.entity-fields-presets').hidden = presets.length === 0;
                presetSelect.innerHTML = '<option value="">Forhåndsoppsett</option>' + presets.map(item => `<option value="${esc(item.key)}">${esc(item.label)}</option>`).join('');
                const disabled = isDisabledEvent();
                host.querySelector('[data-apply-preset]').disabled = disabled || !presets.length;
                presetSelect.disabled = disabled || !presets.length;
                dirty = false;
                savedFields = copy(fields);
                ready = true;
                loading = false;
                render();
                return result;
            } catch (error) {
                if (revision !== refreshRevision || !current()) throw error;
                ready = false;
                loading = false;
                host.querySelector('[data-fields-stage]').innerHTML = `<div class="entity-fields-error" role="alert">${esc(error.message)} <button class="btn btn-sm btn-link" type="button" data-retry>Prøv igjen</button></div>`;
                host.querySelector('[data-retry]').addEventListener('click', refresh);
                throw error;
            } finally {
                if (revision === refreshRevision) loading = false;
            }
        }

        async function save() {
            if (!current() || busy) return false;
            if (!ready || loading) {
                setStatus('Vent til skjemafeltene er lastet før du lagrer.', true);
                return false;
            }
            if (options.entityType === 'event' && registrationType === 'none' && fields.some(field => field.is_visible)) {
                setStatus('Arrangement uten påmelding kan ikke ha synlige skjemafelt.', true);
                return false;
            }
            if (options.entityType === 'event' && registrationType !== 'none') {
                const visible = new Set(fields.filter(field => field.is_visible).map(field => field.field_name));
                const byName = new Map(fields.map(field => [field.field_name, field]));
                if (!['first_name', 'last_name'].every(name => visible.has(name) && byName.get(name)?.is_required) ||
                    !['email', 'phone'].some(name => visible.has(name))) {
                    setStatus('Fornavn og etternavn må være påkrevde, og minst ett kontaktfelt må være synlig.', true);
                    return false;
                }
            }
            if (options.createMode) {
                savedFields = copy(fields);
                dirty = false;
                selectedName = null;
                viewMode = 'active';
                customDraftOpen = false;
                render();
                setStatus('Feltendringer beholdt. De lagres når du oppretter arrangementet eller objektet.', false);
                return true;
            }
            busy = true;
            host.setAttribute('aria-busy', 'true');
            host.querySelectorAll('input,select,textarea,button').forEach(control => {
                control.dataset.disabledBeforeSave = String(control.disabled);
                control.disabled = true;
            });
            const activeSaveBtn = host.querySelector(viewMode === 'available' ? '[data-confirm-available]' : '[data-save]');
            if (activeSaveBtn) activeSaveBtn.classList.add('save-busy');
            setStatus('Lagrer skjemafelt…', false);
            try {
                const payloadFields = copy(fields).map(field => {
                    delete field._newly_created;
                    return field;
                });
                const response = await fetch('/api/save_entity_form_fields.php', {
                    method: 'POST',
                    credentials: 'same-origin',
                    headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify({
                        entity_type: options.entityType,
                        entity_id: options.entityId,
                        fields: payloadFields,
                        expected_revision: serverRevision,
                        csrf_token: csrfToken || window.entityFormCsrfToken
                    })
                });
                const result = await response.json();
                if (!current()) return false;
                if (!response.ok || !result.success) throw new Error(result.message || 'Kunne ikke lagre skjemafelt');
                fields = (result.fields || fields).map((field, index) => normalize(field, index));
                serverRevision = result.revision || serverRevision;
                savedFields = copy(fields);
                selectedName = null;
                viewMode = 'active';
                customDraftOpen = false;
                dirty = false;
                busy = false;
                host.removeAttribute('aria-busy');
                render();
                setStatus('Skjemafelt lagret.', false);
                if (typeof options.onSaved === 'function') options.onSaved();
                return true;
            } catch (error) {
                setStatus(error.message || 'Kunne ikke lagre skjemafelt. Utkastet er beholdt.', true);
                return false;
            } finally {
                busy = false;
                if (current()) {
                    host.removeAttribute('aria-busy');
                    host.querySelectorAll('[data-disabled-before-save]').forEach(control => {
                        control.disabled = control.dataset.disabledBeforeSave === 'true';
                        delete control.dataset.disabledBeforeSave;
                    });
                    if (activeSaveBtn) activeSaveBtn.classList.remove('save-busy');
                }
            }
        }

        host.querySelector('[data-save]')?.addEventListener('click', save);

        return {
            refresh,
            save,
            confirmClose,
            isBusy: () => busy,
            isDirty: () => dirty,
            getFields: () => copy(fields),
            getCsrfToken: () => csrfToken || window.entityFormCsrfToken || '',
            isReady: () => ready && !loading && !!(csrfToken || window.entityFormCsrfToken),
            setRegistrationType: async type => {
                if (busy) return;
                const previousType = registrationType;
                registrationType = type;
                const disabled = isDisabledEvent();
                if (disabled) {
                    host.querySelector('[data-apply-preset]').disabled = true;
                    presetSelect.disabled = true;
                    fields = [];
                    selectedName = null;
                    viewMode = 'active';
                    render();
                } else if (options.createMode && previousType !== type) {
                    await refresh();
                } else if (!options.createMode) {
                    host.querySelector('[data-apply-preset]').disabled = !presets.length;
                    presetSelect.disabled = !presets.length;
                    render();
                }
            },
            reset: () => {
                if (busy) return;
                refreshRevision++;
                loading = false;
                fields = [];
                savedFields = [];
                selectedName = null;
                viewMode = 'active';
                customDraftOpen = false;
                dirty = false;
                ready = false;
                registrationType = '';
                host.querySelector('[data-apply-preset]').disabled = true;
                host.querySelector('[data-preset]').disabled = true;
                const saveButton = host.querySelector('[data-save]');
                if (saveButton) saveButton.disabled = true;
                render();
            }
        };
    }

    window.EntityFormFields = {load, mount};
})();
