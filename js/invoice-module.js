// ════════════════════════════════════════════════════════════
// PAYROLL PRINTS, BUSINESS SETTINGS AND CLOSEOUT INVOICE (Admin)
// The Invoice Receipt screen was removed on 25 Dec 2026 (owner). Kept here,
// because other screens use it: the payroll receipt, worker statement and
// payroll invoice prints, the Business Settings window, and the final invoice
// Project Closeout issues. Saved invoices stay in the `invoices` table and
// clients still see theirs in the portal.
// ════════════════════════════════════════════════════════════

(function () {
    'use strict';

    // ── State ──────────────────────────────────────────────────────────
    let _invoices  = [];   // read just before a closeout invoice, for its number
    let _ownerUid  = null;
    let _defaults  = {};   // cached from settings/invoiceDefaults

    // ══════════════════════════════════════════════════════
    // OWNER UID — handles staff-as-owner context
    // ══════════════════════════════════════════════════════

    async function _resolveOwnerUid() {
        const user = firebase.auth().currentUser;
        if (!user) { _ownerUid = null; return; }
        try {
            const doc = await db.collection('users').doc(user.uid).get();
            if (doc.exists) {
                const data = doc.data();
                _ownerUid = (data.role === 'staff' && data.ownerUid) ? data.ownerUid : user.uid;
            } else {
                _ownerUid = user.uid;
            }
        } catch (e) {
            _ownerUid = user.uid;
        }
    }

    // ══════════════════════════════════════════════════════
    // LOAD BUSINESS DEFAULTS (from settings/invoiceDefaults)
    // ══════════════════════════════════════════════════════

    async function _loadDefaults() {
        try {
            const doc = await db.collection('settings').doc('invoiceDefaults').get();
            if (doc.exists) _defaults = doc.data() || {};
        } catch (e) { /* non-critical */ }
    }

    // ══════════════════════════════════════════════════════
    // BUSINESS SETTINGS MODAL
    // ══════════════════════════════════════════════════════

    // ── Logo helpers ───────────────────────────────────────────────────
    function _logoToBase64(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = e => resolve(e.target.result);
            reader.onerror = reject;
            reader.readAsDataURL(file);
        });
    }

    // Normalize logos array: old format (string[]) → new format ({src, enabled}[])
    function _normLogos(logos) {
        if (!logos) return [];
        return logos.map(l => (typeof l === 'string' ? { src: l, enabled: true } : l));
    }

    function _renderLogoSettingsGrid() {
        const logos = _normLogos(_defaults.logos);
        _defaults.logos = logos; // ensure normalized in memory
        const grid = document.getElementById('isLogoGrid');
        if (!grid) return;
        if (!logos.length) {
            grid.innerHTML = '<div style="color:#9ca3af;font-size:12px;padding:8px 0;">No logos uploaded yet.</div>';
            return;
        }
        grid.innerHTML = logos.map((logo, i) => `
            <div style="position:relative;display:inline-flex;flex-direction:column;align-items:center;margin:4px;gap:4px;">
                <div style="position:relative;">
                    <img src="${_esc(logo.src)}"
                        style="height:56px;max-width:120px;object-fit:contain;border:1.5px solid ${logo.enabled ? '#059669' : '#e5e7eb'};border-radius:8px;background:repeating-conic-gradient(#e5e7eb 0% 25%,#fff 0% 50%) 0 0/12px 12px;padding:4px;opacity:${logo.enabled ? '1' : '0.45'};"
                        onerror="this.style.display='none'">
                    <button onclick="window._invRemoveLogo(${i})" title="Remove"
                        style="position:absolute;top:-6px;right:-6px;width:20px;height:20px;border-radius:50%;background:#ef4444;color:#fff;border:none;cursor:pointer;font-size:12px;display:flex;align-items:center;justify-content:center;">✕</button>
                </div>
                <div style="display:flex;align-items:center;gap:4px;">
                    ${i > 0 ? `<button onclick="window._invMoveLogo(${i},-1)" title="Move left"
                        style="width:20px;height:20px;border-radius:50%;background:#1e3a5f;color:#fff;border:none;cursor:pointer;font-size:11px;">◀</button>` : '<span style="width:20px;"></span>'}
                    <label title="Show in print" style="cursor:pointer;display:flex;align-items:center;">
                        <input type="checkbox" ${logo.enabled ? 'checked' : ''} onchange="window._invToggleLogo(${i},this.checked)"
                            style="width:13px;height:13px;cursor:pointer;">
                    </label>
                    ${i < logos.length - 1 ? `<button onclick="window._invMoveLogo(${i},1)" title="Move right"
                        style="width:20px;height:20px;border-radius:50%;background:#1e3a5f;color:#fff;border:none;cursor:pointer;font-size:11px;">▶</button>` : '<span style="width:20px;"></span>'}
                </div>
            </div>`).join('');
    }

    window._invRemoveLogo = function (i) {
        if (!_defaults.logos) return;
        _defaults.logos.splice(i, 1);
        _renderLogoSettingsGrid();
    };

    window._invMoveLogo = function (i, dir) {
        const logos = _defaults.logos || [];
        const j = i + dir;
        if (j < 0 || j >= logos.length) return;
        [logos[i], logos[j]] = [logos[j], logos[i]];
        _renderLogoSettingsGrid();
    };

    window._invToggleLogo = function (i, enabled) {
        const logos = _defaults.logos || [];
        if (logos[i]) logos[i].enabled = enabled;
        _renderLogoSettingsGrid();
    };

    // Save writes every box, so the window never opens on details it has not read:
    // blank boxes would be saved over the logos, address and bank details.
    window.invOpenSettings = async function () {
        try {
            const doc = await db.collection('settings').doc('invoiceDefaults').get();
            _defaults = doc.exists ? (doc.data() || {}) : {};
        } catch (e) {
            console.error('Business settings: load error', e);
            alert('Could not load the business settings. Check your connection and try again.');
            return;
        }
        document.getElementById('invSettingsModal')?.remove();
        const d = _defaults;
        const pm = (d.paymentDetails && d.paymentDetails.method) || 'bank';
        const pd = d.paymentDetails || {};
        if (!_defaults.logos) _defaults.logos = [];

        const PH_BANKS = ['BDO Unibank','Bank of the Philippine Islands (BPI)','Metrobank','PNB (Philippine National Bank)',
            'Landbank of the Philippines','DBP (Development Bank of the Philippines)','UnionBank','Chinabank',
            'Robinsons Bank','EastWest Bank','Security Bank','RCBC','UCPB','Asia United Bank (AUB)',
            'Philippine Savings Bank (PSBank)','Maybank Philippines','Sterling Bank of Asia','CTBC Bank Philippines',
            'Bank of Commerce','PBB (Philippine Business Bank)'];
        const bankOptions = PH_BANKS.map(b => `<option value="${_esc(b)}" ${pd.bank === b ? 'selected' : ''}>${_esc(b)}</option>`).join('');

        const modal = document.createElement('div');
        modal.id = 'invSettingsModal';
        modal.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.45);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px;';
        modal.innerHTML = `
        <div style="background:#fff;border-radius:14px;width:100%;max-width:560px;max-height:92vh;overflow-y:auto;box-shadow:0 8px 40px rgba(0,0,0,0.18);">
            <div style="display:flex;align-items:center;justify-content:space-between;padding:18px 22px;border-bottom:1px solid #f3f4f6;">
                <div>
                    <div style="font-size:15px;font-weight:700;color:#1a1a2e;">Business Settings</div>
                    <div style="font-size:12px;color:#6b7280;margin-top:2px;">These details appear on printed receipts and invoices</div>
                </div>
                <button onclick="document.getElementById('invSettingsModal').remove()"
                    style="background:none;border:none;cursor:pointer;color:#6b7280;padding:4px;">
                    <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                </button>
            </div>
            <div style="padding:20px 22px;display:flex;flex-direction:column;gap:14px;">

                <div class="inv-section-title">Company Information</div>
                <div class="inv-form-grid inv-form-grid--2">
                    <div class="inv-field inv-field--wide">
                        <label>Business Name</label>
                        <input class="inv-input" id="isBizName" value="${_esc(d.businessName || '')}">
                    </div>
                    <div class="inv-field">
                        <label>TIN No. <span style="font-weight:400;color:#9ca3af;">(optional)</span></label>
                        <input class="inv-input" id="isBizTin" value="${_esc(d.businessTin || '')}">
                    </div>
                    <div class="inv-field inv-field--wide">
                        <label>Business Address</label>
                        <input class="inv-input" id="isBizAddr" value="${_esc(d.businessAddress || '')}">
                    </div>
                </div>

                <!-- ── LOGO SECTION ── -->
                <div class="inv-section-title" style="margin-top:4px;">Invoice Logos</div>
                <div style="font-size:12px;color:#6b7280;margin-top:-8px;">Logos appear side-by-side in the invoice header. PNG with transparent background recommended.</div>

                <!-- Current logos -->
                <div id="isLogoGrid" style="display:flex;flex-wrap:wrap;align-items:center;gap:6px;min-height:32px;"></div>

                <!-- Upload button -->
                <div style="display:flex;align-items:center;gap:10px;">
                    <label for="isLogoUpload" style="display:inline-flex;align-items:center;gap:6px;padding:7px 14px;background:#f0fdf4;border:1.5px dashed #059669;border-radius:8px;cursor:pointer;font-size:12px;font-weight:600;color:#059669;">
                        <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
                        Upload Logo
                    </label>
                    <input type="file" id="isLogoUpload" accept="image/png,image/jpeg,image/svg+xml,image/webp" multiple style="display:none;"
                        onchange="window._invHandleLogoUpload(this)">
                    <span style="font-size:11px;color:#9ca3af;">PNG, JPG, SVG · max 3 logos</span>
                </div>

                <div class="inv-section-title" style="margin-top:4px;">Payment Receiving Details</div>
                <div style="display:flex;gap:10px;margin-bottom:4px;">
                    <label style="display:flex;align-items:center;gap:6px;font-size:13px;cursor:pointer;">
                        <input type="radio" name="isPayMethod" value="bank" ${pm === 'bank' ? 'checked' : ''} onchange="window._isTogglePay(this.value)"> Bank Transfer
                    </label>
                    <label style="display:flex;align-items:center;gap:6px;font-size:13px;cursor:pointer;">
                        <input type="radio" name="isPayMethod" value="gcash" ${pm === 'gcash' ? 'checked' : ''} onchange="window._isTogglePay(this.value)"> GCash
                    </label>
                </div>

                <div id="isPayBank" style="display:${pm === 'bank' ? 'grid' : 'none'};grid-template-columns:1fr 1fr;gap:10px;">
                    <div class="inv-field inv-field--wide">
                        <label>Bank Name</label>
                        <select class="inv-input" id="isBankName"><option value="">— Select Bank —</option>${bankOptions}</select>
                    </div>
                    <div class="inv-field">
                        <label>Account No.</label>
                        <input class="inv-input" id="isBankAccNo" value="${_esc(pd.accountNo || '')}">
                    </div>
                    <div class="inv-field">
                        <label>Account Name</label>
                        <input class="inv-input" id="isBankAccName" value="${_esc(pd.accountName || '')}">
                    </div>
                    <div class="inv-field">
                        <label>Branch</label>
                        <input class="inv-input" id="isBankBranch" value="${_esc(pd.branch || '')}">
                    </div>
                </div>

                <div id="isPayGcash" style="display:${pm === 'gcash' ? 'grid' : 'none'};grid-template-columns:1fr 1fr;gap:10px;">
                    <div class="inv-field">
                        <label>GCash Number</label>
                        <input class="inv-input" id="isGcashNum" placeholder="09XXXXXXXXX" value="${_esc(pd.gcashNumber || '')}">
                    </div>
                    <div class="inv-field">
                        <label>Account Name</label>
                        <input class="inv-input" id="isGcashName" value="${_esc(pd.gcashName || '')}">
                    </div>
                </div>

                <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:8px;">
                    <button class="inv-btn inv-btn-outline" onclick="document.getElementById('invSettingsModal').remove()">Cancel</button>
                    <button class="inv-btn inv-btn-primary" onclick="window.invSaveSettings()">
                        <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="margin-right:4px;"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg>
                        Save Settings
                    </button>
                </div>
            </div>
        </div>`;
        document.body.appendChild(modal);
        modal.addEventListener('click', e => { if (e.target === modal) modal.remove(); });
        // Render existing logos after modal is in DOM
        _renderLogoSettingsGrid();
    };

    window._invHandleLogoUpload = async function (input) {
        const files = Array.from(input.files);
        if (!_defaults.logos) _defaults.logos = [];
        _defaults.logos = _normLogos(_defaults.logos); // ensure normalized
        for (const file of files) {
            if (_defaults.logos.length >= 3) { alert('Maximum 3 logos allowed.'); break; }
            if (file.size > 2 * 1024 * 1024) { alert(`"${file.name}" exceeds 2 MB and was skipped.`); continue; }
            const b64 = await _logoToBase64(file);
            _defaults.logos.push({ src: b64, enabled: true });
        }
        input.value = '';
        _renderLogoSettingsGrid();
    };

    window._isTogglePay = function (method) {
        const bank  = document.getElementById('isPayBank');
        const gcash = document.getElementById('isPayGcash');
        if (!bank || !gcash) return;
        bank.style.display  = method === 'bank'  ? 'grid' : 'none';
        gcash.style.display = method === 'gcash' ? 'grid' : 'none';
    };

    window.invSaveSettings = async function () {
        const method = document.querySelector('input[name="isPayMethod"]:checked')?.value || 'bank';
        let pd;
        if (method === 'gcash') {
            pd = {
                method: 'gcash',
                gcashNumber: document.getElementById('isGcashNum')?.value.trim() || '',
                gcashName:   document.getElementById('isGcashName')?.value.trim() || ''
            };
        } else {
            pd = {
                method: 'bank',
                bank:        document.getElementById('isBankName')?.value || '',
                accountNo:   document.getElementById('isBankAccNo')?.value.trim() || '',
                accountName: document.getElementById('isBankAccName')?.value.trim() || '',
                branch:      document.getElementById('isBankBranch')?.value.trim() || ''
            };
        }
        const newDefaults = {
            businessName:    document.getElementById('isBizName')?.value.trim() || '',
            businessTin:     document.getElementById('isBizTin')?.value.trim()  || '',
            businessAddress: document.getElementById('isBizAddr')?.value.trim() || '',
            paymentDetails:  pd,
            logos:           _normLogos(_defaults.logos)
        };
        try {
            await db.collection('settings').doc('invoiceDefaults').set(newDefaults, { merge: true });
            _defaults = newDefaults;
            document.getElementById('invSettingsModal')?.remove();
            _showToast('Business settings saved successfully.');
        } catch (e) {
            alert('Failed to save settings: ' + e.message);
        }
    };

    function _showToast(msg) {
        const t = document.createElement('div');
        t.textContent = msg;
        t.style.cssText = 'position:fixed;bottom:24px;right:24px;background:#1e3a5f;color:#fff;padding:12px 20px;border-radius:8px;font-size:13px;font-weight:600;z-index:99999;box-shadow:0 4px 12px rgba(0,0,0,0.2);';
        document.body.appendChild(t);
        setTimeout(() => t.remove(), 3000);
    }

    // out — either COMPLETED (finished properly) or TERMINATED (cut short).
    // The line item describes the balance still owed at closeout. Carries `terminationRequestId` for the
    // audit trail.
    //
    // The amount is identical for both endings — this is a cost-plus system,
    // so the client owes actual direct costs + management fee either way and
    // `budget` is an estimate, never a price. Only the wording differs, and
    // it matters: a client who finished a project should not receive a
    // document that says their project was terminated.

    // The next invoice number is one more than the highest already issued, so the
    // issued ones are read first.
    async function _loadInvoices() {
        try {
            const snap = await db.collection('invoices').where('userId', '==', _ownerUid).get();
            _invoices = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        } catch (e) {
            console.warn('InvoiceModule: could not read issued invoices', e);
        }
    }

    window.invGenerateFromCloseout = async function (req) {
        try {
            if (!_ownerUid) await _resolveOwnerUid();
            if (!_defaults || !Object.keys(_defaults).length) await _loadDefaults();
            await _loadInvoices();

            const invoiceNo = await _generateInvoiceNo();
            const amount    = Number(req.remainingBalance) || 0;
            if (amount <= 0) return null;
            const pd        = _defaults.paymentDetails || {};
            const done      = req.outcome === 'completed';
            const proj      = req.projectName || 'Untitled';
            const desc      = done
                ? `Final balance — Project completed: ${proj}`
                : `Final balance — Project terminated: ${proj}`;
            const noteText  = done
                ? 'Final invoice issued upon completion of construction project. Please settle the remaining balance to close out the project.'
                : 'Final invoice issued upon termination of construction project. Please settle the remaining balance.';

            const data = {
                userId:          _ownerUid,
                invoiceNo,
                date:            _todayStr(),
                businessName:    _defaults.businessName    || '',
                businessTin:     _defaults.businessTin     || '',
                businessAddress: _defaults.businessAddress || '',
                clientName:      req.clientName || req.clientEmail || '',
                clientTin:       '',
                clientAddress:   '',
                items: [{ description: desc, qty: 1, unitPrice: amount, discount: 0, amount }],
                subtotal:        amount,
                totalAmount:     amount,
                paymentDetails:  { ...pd },
                showLogo:        _defaults.showLogo !== false,
                docTitle:        _defaults.docTitle || '',
                partyLabel:      _defaults.partyLabel || '',
                signatories:     { ..._defaults.signatories },
                notes:           noteText,
                status:          'issued',
                terminationRequestId: req.id || '',
                clientEmail:     req.clientEmail || '',
                clientUid:       req.clientUid   || ''
            };

            const now = firebase.firestore.FieldValue.serverTimestamp();
            const ref = await db.collection('invoices').add({
                ...data,
                createdAt: now,
                updatedAt: now,
                createdBy: firebase.auth().currentUser?.uid || ''
            });

            _invoices.unshift({ id: ref.id, ...data });

            // Notify the client. They're already getting the closeout
            // notification from termination-requests.js; this is the matching
            // "and here's what you owe" message. Two distinct events, two
            // notifications, both navigate to different sections.
            if (req.clientUid) {
                const peso = '₱' + amount.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
                db.collection('notifications').doc(req.clientUid).collection('items').add({
                    type:      'invoice_issued',
                    message:   `Final invoice ${data.invoiceNo} (${peso}) has been issued for the ${done ? 'completed' : 'terminated'} project "${proj}".`,
                    isRead:    false,
                    relatedId: ref.id,
                    createdAt: firebase.firestore.FieldValue.serverTimestamp()
                }).catch(e => console.warn('closeout invoice notify error:', e));
            }

            return ref.id;
        } catch (e) {
            console.error('InvoiceModule: closeout auto-generate error', e);
            return null;
        }
    };

    // Back-compat alias — the old name meant "terminated" only.
    window.invGenerateFromTermination = window.invGenerateFromCloseout;

    // Centred logo strip across the top of the payroll invoice.
    function _buildLogoHtml(logos) {
        if (!logos || !logos.length) return '';
        // Normalize and filter to only enabled logos
        const enabled = _normLogos(logos).filter(l => l.enabled !== false);
        if (!enabled.length) return '';
        const imgs = enabled.map(l =>
            `<img src="${_esc(l.src)}"
                  style="height:64px;max-width:140px;width:auto;object-fit:contain;flex-shrink:0;mix-blend-mode:multiply;"
                  onerror="this.style.display='none'">`
        ).join('');
        const justification = enabled.length === 1 ? 'center' : 'space-evenly';
        return `
  <div style="display:flex;align-items:center;justify-content:${justification};gap:24px;
              padding:12px 0 16px;border-bottom:2.5px solid #1e3a5f;margin-bottom:18px;
              flex-wrap:nowrap;overflow:hidden;">
    ${imgs}
  </div>`;
    }

    // ══════════════════════════════════════════════════════
    // HELPERS
    // ══════════════════════════════════════════════════════

    // HTML-escape for innerHTML strings
    function _esc(s) {
        return String(s || '')
            .replace(/&/g, '&amp;').replace(/</g, '&lt;')
            .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    function _todayStr() {
        // Local date — toISOString is UTC, which in PH is still yesterday before 8AM
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }

    // ══════════════════════════════════════════════════════
    // ACKNOWLEDGE INVOICE — Single payroll entry
    // ══════════════════════════════════════════════════════

    // A statement or receipt reads payroll just before printing, because Project
    // Control's list above its button is live and the two must agree. The window
    // opens first, on the click itself: opened after a wait it can be blocked.
    // If it cannot be printed from current figures, the window closes and nothing
    // is printed, never the page's older copy.
    function _openPrintWindow(features, blockedMessage) {
        const w = window.open('', '_blank', features);
        if (!w) { alert(blockedMessage); return null; }
        w.document.write('<p style="font:14px Arial,sans-serif;padding:24px;color:#555">Preparing…</p>');
        return w;
    }
    function _stopPrint(w, message) {
        w.close();
        alert(message);
    }
    const _PRINT_READ_FAILED = 'Could not load the latest payroll, so nothing was printed. Check your connection and try again.';

    window.printSinglePayrollInvoice = async function (payrollId) {
        const w = _openPrintWindow('width=720,height=960', 'Please allow pop-ups to print the invoice.');
        if (!w) return;
        try {
            await _writeSinglePayrollInvoice(w, payrollId);
        } catch (err) {
            console.error('printSinglePayrollInvoice:', err);
            _stopPrint(w, _PRINT_READ_FAILED);
        }
    };

    async function _writeSinglePayrollInvoice(w, payrollId) {
        if (!_ownerUid) await _resolveOwnerUid();
        if (!_defaults || !Object.keys(_defaults).length) await _loadDefaults();

        const snap = await db.collection('payroll').doc(payrollId).get();
        if (!snap.exists) {
            _stopPrint(w, 'This payroll entry no longer exists, so nothing was printed. It may have been deleted from another tab or account.');
            return;
        }
        const p = { id: snap.id, ...snap.data() };

        const _projs   = (typeof expProjects !== 'undefined' ? expProjects : []);
        const _folders = (typeof expFolders  !== 'undefined' ? expFolders  : []);
        const proj     = _projs.find(pr => pr.id === p.projectId) || null;
        const folder   = proj && proj.folderId ? _folders.find(f => f.id === proj.folderId) || null : null;
        const projectName = folder ? folder.name : (proj ? (proj.month + ' ' + proj.year) : 'Labor & Payroll');

        // Blank, not '—': the letterhead omits an address/TIN line it doesn't have.
        const bizName = _defaults.businessName    || "DAC's Building Design Services";
        const bizTin  = _defaults.businessTin     || '';
        const bizAddr = _defaults.businessAddress || '';

        const esc     = s => String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
        const fmt     = n => '&#8369;&nbsp;' + Number(n || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        const fmtDate = d => { if (!d) return '—'; try { return new Date(d).toLocaleDateString('en-PH',{year:'numeric',month:'long',day:'numeric'}); } catch(e){ return d; } };

        const invoiceNo = await _generateInvoiceNo();
        const today     = new Date().toLocaleDateString('en-PH',{year:'numeric',month:'long',day:'numeric'});
        const totalSalary = p.totalSalary || (Number(p.dailyRate||0) * Number(p.daysWorked||0));

        // "Paraan ng Bayad" prints the four channels form-style with the one this
        // entry actually used underlined — how a paper voucher ticks a box.
        // Cheque is on the form but not (yet) a saved value, so it never matches.
        const _method = p.paymentMethod || '';
        const _modes  = [['cash','Cash'], ['gcash','GCash'], ['bank_transfer','Bank Transfer'], ['cheque','Cheque']];
        const modeRow = '<div class="ws-modes">' + _modes.map(([k, lbl]) =>
            k === _method ? '<strong class="on">' + lbl + '</strong>' : lbl
        ).join(' <span class="sep">/</span> ') + '</div>';

        w.document.open();
        w.document.write(`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Acknowledge Invoice — ${esc(p.workerName||'Worker')}</title>
<style>${window.dacsStatementCSS()}</style>
</head>
<body>
<div class="page">
${window.dacsStatementHead({
    title: 'Acknowledge<br>Invoice',
    kicker: 'Resibo ng Bayad',
    bizName, bizAddr, bizTin,
    meta: [{ k: 'Invoice No.', v: invoiceNo }, { k: 'Petsa / Date', v: today }]
})}
  <div class="ws-band" style="grid-template-columns:1.5fr 1fr 1.4fr 1fr;">
    <div>
      <div class="ws-lbl">Manggagawa</div>
      <div class="ws-band-v">${esc(p.workerName||'—')}</div>
    </div>
    <div>
      <div class="ws-lbl">Trabaho / Role</div>
      <div class="ws-band-v sm">${esc(p.role||'—')}</div>
    </div>
    <div>
      <div class="ws-lbl">Proyekto</div>
      <div class="ws-band-v sm">${esc(projectName)}</div>
    </div>
    <div>
      <div class="ws-lbl">Petsa ng Bayad</div>
      <div class="ws-band-v sm">${fmtDate(p.paymentDate)}</div>
    </div>
  </div>
  <div class="ws-body">
    <div class="ws-lbl ws-sec">Salary breakdown</div>
    <table class="ws-tbl">
      <thead>
        <tr>
          <th>Deskripsyon / Description</th>
          <th style="width:78px;" class="ws-c">Araw</th>
          <th style="width:112px;" class="ws-r">Daily Rate</th>
          <th style="width:126px;" class="ws-r">Kabuuan</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>${esc(p.role||'Labor')} — ${esc(p.workerName||'—')}</td>
          <td class="ws-c">${p.daysWorked||0}</td>
          <td class="ws-r">${Number(p.dailyRate)||0 ? fmt(p.dailyRate) : '<span class="ws-muted">Lump sum</span>'}</td>
          <td class="ws-amt">${fmt(totalSalary)}</td>
        </tr>
      </tbody>
    </table>
    <div class="ws-tot-wrap">
      <div class="ws-tot">
        <div class="ws-grand" style="margin-top:0;"><span class="l">Kabuuang Babayaran</span><span class="v">${fmt(totalSalary)}</span></div>
      </div>
    </div>
    ${p.notes ? `<div class="ws-note"><div class="ws-lbl" style="margin-bottom:6px;">Tala / Notes</div><div class="ws-note-t">${esc(p.notes)}</div></div>` : ''}
    <div class="ws-panel">
      <div>
        <div class="ws-lbl">Paraan ng Bayad</div>
        ${modeRow}
      </div>
      <div>
        <div class="ws-lbl">Detalye</div>
        <div class="ws-kv">
          <span class="k">Naitala</span><span class="v">${esc(window.dacsPayMethodLabel(p.paymentMethod))}</span>
          ${p.pettyCashBy ? '<span class="k">Galing sa / Paid from</span><span class="v">' + esc(window.DacsPettyCash ? window.DacsPettyCash.tag(p.pettyCashBy) : 'Petty cash') + '</span>' : ''}
          <span class="k">Tatanggap</span><span class="v">${esc(p.workerName||'—')}</span>
        </div>
      </div>
    </div>
    <div class="ws-box">
      <div class="ws-lbl" style="margin-bottom:10px;">Pagkilala / Acknowledgement</div>
      <p>Ako, si <strong>${esc(p.workerName||'ang nakalagda sa ibaba')}</strong>, ay kinikilalang natanggap ko ang halagang
      <strong>${fmt(totalSalary)}</strong> bilang buong bayad sa trabahong naibigay sa proyektong nakasaad sa itaas.
      Wala na akong iba pang hinihinging bayad para sa mga araw na ito.</p>
    </div>
  </div>
${window.dacsStatementSigns([
    { label: 'Pirma ng Manggagawa', name: p.workerName || '' },
    { label: 'Inihanda ni / Prepared by' },
    { label: 'Inaprubahan ni / Approved by' }
])}
${window.dacsStatementFoot([bizName, bizAddr].filter(Boolean).join(' · '), invoiceNo + ' · Pahina 1 / 1')}
</div>
${window.dacsStatementPrintScript()}
</body>
</html>`);
        w.document.close();
    }

    // ══════════════════════════════════════════════════════
    // WORKER STATEMENT OF ACCOUNT — all of ONE worker's labor
    // entries within a single project folder (all-time).
    // ══════════════════════════════════════════════════════

    // `category` (migration 0057) scopes which contracts back the statement:
    // 'labor' (default) = in-house worker; 'outsource' = outside vendor. Without
    // it a vendor sharing a worker's name would pull both kinds into one document.
    window.printWorkerLaborSOA = async function (workerName, folderId, category) {
        const w = _openPrintWindow('width=870,height=1100', 'Please allow pop-ups to print the statement.');
        if (!w) return;
        try {
            await _writeWorkerLaborSOA(w, workerName, folderId, category);
        } catch (err) {
            console.error('printWorkerLaborSOA:', err);
            _stopPrint(w, _PRINT_READ_FAILED);
        }
    };

    async function _writeWorkerLaborSOA(w, workerName, folderId, category) {
        const _soaCat    = category === 'outsource' ? 'outsource' : 'labor';
        const _soaIsVend = _soaCat === 'outsource';
        const _catOf     = c => (c && c.category === 'outsource') ? 'outsource' : 'labor';
        if (!_ownerUid) await _resolveOwnerUid();
        if (!_defaults || !Object.keys(_defaults).length) await _loadDefaults();

        const _allPay  = await _ovReadPayroll();
        const _projs   = (typeof expProjects !== 'undefined' ? expProjects : []);
        const _folders = (typeof expFolders  !== 'undefined' ? expFolders  : []);

        const folder      = _folders.find(f => f.id === folderId) || null;
        const projectName = folder ? folder.name : 'Labor & Payroll';
        const periodIds   = new Set(_projs.filter(p => p.folderId === folderId).map(p => p.id));

        // Include payments by typed name OR linked to a contract owned by this worker,
        // so a name mismatch (payment "Mark Frias" vs contract "Mark Frias (Demolition)")
        // still gathers the right entries.
        //
        // Linked Labor (migration 0113): an 'acct:<id>' key is ONE linked WorkMate
        // account — its own contracts and their payments only, never anyone who
        // shares its typed name. A typed name, as before, now leaves out payments
        // on LINKED contracts: those belong to their account's statement.
        const _allC0  = (typeof expLaborContracts !== 'undefined' ? expLaborContracts : []);
        const _acct   = (typeof workerName === 'string' && workerName.indexOf('acct:') === 0) ? workerName.slice(5) : null;
        const _linked = new Set(_allC0.filter(c => c.workerId).map(c => c.id));
        const _wcIds = new Set(
            _allC0
                .filter(c => _catOf(c) === _soaCat && (_acct
                    ? c.workerId === _acct
                    : (!c.workerId && (c.workerName || '') === workerName)))
                .map(c => c.id)
        );
        if (_acct) {
            const c0 = _allC0.find(c => c.workerId === _acct);
            workerName = c0 ? (c0.workerName || 'Worker') + (window.LinkedLabor ? window.LinkedLabor.tagOf(c0) : '') : 'Worker';
        }
        let entries = _allPay
            .filter(p => periodIds.has(p.projectId) && (_acct
                ? !!(p.contractId && _wcIds.has(p.contractId))
                : (((p.workerName || '') === workerName && !(p.contractId && _linked.has(p.contractId)))
                   || (p.contractId && _wcIds.has(p.contractId)))))
            .sort((a, b) => new Date(a.paymentDate || 0) - new Date(b.paymentDate || 0));
        if (!entries.length) { _stopPrint(w, 'No labor entries found for ' + workerName + ' in this project.'); return; }

        const role    = (entries.find(e => e.role) || {}).role || '—';
        // Blank, not '—': the letterhead omits an address/TIN line it doesn't have.
        const bizName = _defaults.businessName    || "DAC's Building Design Services";
        const bizTin  = _defaults.businessTin     || '';
        const bizAddr = _defaults.businessAddress || '';

        const fmt     = n => '&#8369;&nbsp;' + Number(n || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        const esc     = s => String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
        const fmtDate = d => { if (!d) return '—'; try { return new Date(d).toLocaleDateString('en-PH',{year:'numeric',month:'short',day:'numeric'}); } catch(e){ return d; } };
        const cap     = s => { s = String(s || ''); return s ? s.charAt(0).toUpperCase() + s.slice(1) : '—'; };

        // One row per payment. The category cell carries the labour class and
        // the role, with the days × rate breakdown trailing in grey — a lump-sum
        // (pakyaw) row has no daily rate to show, so it just reads "Lump sum".
        let itemRows = '', rowNum = 0, grandTotal = 0, totalDays = 0;
        entries.forEach(p => {
            rowNum++;
            grandTotal += (p.totalSalary || 0);
            totalDays  += Number(p.daysWorked) || 0;
            const days = Number(p.daysWorked) || 0;
            const rate = Number(p.dailyRate)  || 0;
            const detail = (days && rate)
                ? ' <span class="ws-muted">· ' + days + ' araw × ' + fmt(rate) + '</span>'
                : ' <span class="ws-muted">· Lump sum</span>';
            itemRows += `<tr>
                <td class="ws-muted">${rowNum}</td>
                <td>${fmtDate(p.paymentDate)}</td>
                <td>${esc(cap(p.laborType || 'direct'))}${p.role ? ' — ' + esc(p.role) : ''}${detail}</td>
                <td>${esc(window.dacsPayMethodLabel(p.paymentMethod))}</td>
                <td class="ws-amt">${fmt(p.totalSalary)}</td>
            </tr>`;
        });

        // Left half of the grey panel: what was ACTUALLY paid and how, tallied
        // from the entries (payroll.payment_method, migration 0037).
        const splitBlock = window.dacsPayMethodSplit(entries, fmt);

        const invoiceNo = await _generateInvoiceNo();
        const today     = new Date().toLocaleDateString('en-PH',{year:'numeric',month:'long',day:'numeric'});

        // Contract status (Completed / Over cap / Ongoing) from this worker's contract(s).
        const _allC      = (typeof expLaborContracts !== 'undefined' ? expLaborContracts : [])
            .filter(c => _catOf(c) === _soaCat);
        const _entryCids = new Set(entries.map(p => p.contractId).filter(Boolean));
        const _wContracts = _allC.filter(c => _wcIds.has(c.id) || _entryCids.has(c.id));

        // Contract position — hoisted out of the status-pill branch below because
        // the Contract band also needs it. Same arithmetic the Worker Tracker row
        // uses in portal-app.compiled.js (agreed = Σ agreedAmount, paid = Σ of the
        // entries drawn against those contracts) so the two never disagree.
        let _stLabel = '', _agreed = 0, _paid = 0, _remaining = 0, _pct = 0, _isDaily = false;
        const _jobs = _wContracts.length;
        if (_jobs) {
            // DAILY BASIS contracts (migration 0063) are UNCAPPED, so they
            // contribute a real `paid` but no cap. Folding them into the agreed
            // total would state a ceiling nobody set; on an all-daily worker the
            // band is dropped for a daily one instead. Mirrors the Worker
            // Tracker card in portal-app.compiled.js.
            const _isD = (c) => (typeof window.lcIsDaily === 'function' ? window.lcIsDaily(c) : !!c && c.payBasis === 'daily');
            _isDaily = _wContracts.every(_isD);
            _agreed = _wContracts.reduce((s, c) => s + (_isD(c) ? 0 : (parseFloat(c.agreedAmount) || 0)), 0);
            const _wcSet = new Set(_wContracts.map(c => c.id));
            _paid = entries.filter(p => p.contractId && _wcSet.has(p.contractId)).reduce((s, p) => s + (parseFloat(p.totalSalary) || 0), 0);
            // The shared helper (print-utils.js) owns the arithmetic and the
            // labels, so this statement and Project Management's can never state
            // a worker's position differently.
            const _cs = window.dacsContractStat({ jobs: _jobs, agreed: _agreed, paid: _paid, daily: _isDaily });
            _remaining = _cs.remaining; _pct = _cs.pct; _stLabel = _cs.label;
        }

        // The Contract band, built by the SHARED helper (print-utils.js) — the
        // same one Project Management's SOA uses. It returns '' for a plain
        // payroll worker (no contract, so no balance to state) and drops the
        // progress bar for a daily hire, whose work has no target to fill.
        const _contractBand = window.dacsContractBand({ jobs: _jobs, agreed: _agreed, paid: _paid, daily: _isDaily });
        const _stPill = _stLabel
            ? `<div class="${window.dacsStatusPillClass(_stLabel)}">${esc(_stLabel)}</div>`
            : '<div class="ws-band-v sm">—</div>';

        // Contract type for this worker (shown under the name): Pakyaw / In-house.
        // If they have contracts of one type, show it; mixed → "Pakyaw & In-house";
        // no contract on record → "Payroll (no contract)".
        let _contractType = 'Payroll (no contract)';
        if (_wContracts.length) {
            const _types = new Set(_wContracts.map(c => c.payType === 'inhouse' ? 'In-house' : 'Pakyaw'));
            _contractType = [..._types].join(' & ');
        }

        w.document.open();
        w.document.write(`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Statement of Account — ${esc(workerName)}</title>
<style>${window.dacsStatementCSS()}</style>
</head>
<body>
<div class="page">
${window.dacsStatementHead({
    title: 'Statement<br>of Account',
    kicker: _soaIsVend ? 'Out Source' : 'Labor & Payroll',
    bizName, bizAddr, bizTin,
    meta: [{ k: 'SOA No.', v: invoiceNo }, { k: 'Petsa / Date', v: today }]
})}
  <div class="ws-band" style="grid-template-columns:1.6fr 1.4fr 1fr;">
    <div>
      <div class="ws-lbl">Manggagawa / Worker</div>
      <div class="ws-band-v">${esc(workerName)}</div>
      <div class="ws-band-s">${esc(_contractType)}${role !== '—' ? ' · ' + esc(role) : ''}</div>
    </div>
    <div>
      <div class="ws-lbl">Proyekto / Project</div>
      <div class="ws-band-v sm">${esc(projectName)}</div>
    </div>
    <div>
      <div class="ws-lbl">Kalagayan / Status</div>
      ${_stPill}
    </div>
  </div>
${_contractBand}
  <div class="ws-body">
    <div class="ws-lbl ws-sec">Mga Naibayad / Labor entries</div>
    <table class="ws-tbl">
      <thead>
        <tr>
          <th style="width:28px;">#</th>
          <th style="width:92px;">Petsa</th>
          <th>Kategorya / Category</th>
          <th style="width:132px;">Bayad sa / Paid via</th>
          <th style="width:116px;" class="ws-r">Halaga</th>
        </tr>
      </thead>
      <tbody>${itemRows}</tbody>
    </table>
    <div class="ws-tot-wrap">
      <div class="ws-tot">
        <div class="ws-tot-row${totalDays ? '' : ' rule'}"><span>Bilang ng entry / Entries</span><b>${entries.length}</b></div>
        ${totalDays ? `<div class="ws-tot-row rule"><span>Kabuuang araw / Total days</span><b>${totalDays}</b></div>` : ''}
        <div class="ws-grand"><span class="l">Kabuuan / Total</span><span class="v">${fmt(grandTotal)}</span></div>
      </div>
    </div>
  </div>
  <div class="ws-panel">
    <div>
      <div class="ws-lbl">Paraan ng Bayad / Paid via</div>
      ${splitBlock || '<div class="ws-modes">Hindi nakatala / Not recorded</div>'}
    </div>
    <div>
      <div class="ws-lbl">Tatanggap / Payee</div>
      <div class="ws-kv">
        <span class="k">Pangalan</span><span class="v">${esc(workerName)}</span>
        <span class="k">Trabaho</span><span class="v">${esc(role)}</span>
        <span class="k">Kontrata</span><span class="v">${esc(_contractType)}</span>
      </div>
    </div>
  </div>
${window.dacsStatementSigns([
    { label: 'Inihanda ni / Prepared by' },
    { label: 'Tinanggap ni / Received by', name: workerName },
    { label: 'Inaprubahan ni / Approved by' }
])}
${window.dacsStatementFoot([bizName, bizAddr].filter(Boolean).join(' · '), invoiceNo + ' · Pahina 1 / 1')}
</div>
${window.dacsStatementPrintScript()}
</body>
</html>`);
        w.document.close();
    };

    // ══════════════════════════════════════════════════════
    // PAYROLL INVOICE — Print from Labor/Payroll tab
    // ══════════════════════════════════════════════════════

    window.printPayrollInvoice = async function () {
        if (!_ownerUid) await _resolveOwnerUid();
        if (!_defaults || !Object.keys(_defaults).length) await _loadDefaults();

        // Pull payroll entries — use globals from expenses-module.js
        /* globals: expCurrentProject, expCurrentFolder, expPayroll, expProjects, expFolders, _ovAllPayroll */
        const _proj   = (typeof expCurrentProject !== 'undefined' ? expCurrentProject : null);
        const _folder = (typeof expCurrentFolder  !== 'undefined' ? expCurrentFolder  : null);
        const _allPay = (typeof _ovAllPayroll !== 'undefined' && _ovAllPayroll.length)
                        ? _ovAllPayroll
                        : (typeof expPayroll !== 'undefined' ? expPayroll : []);
        const _projs  = (typeof expProjects !== 'undefined' ? expProjects : []);
        const _folders= (typeof expFolders  !== 'undefined' ? expFolders  : []);

        let entries = [];
        if (_proj) {
            entries = _allPay.filter(p => p.projectId === _proj.id);
            if (!entries.length && _proj.folderId) {
                const mn = ['January','February','March','April','May','June','July','August','September','October','November','December'];
                entries = _allPay.filter(p => {
                    if (!p.paymentDate) return false;
                    const d = new Date(p.paymentDate);
                    return mn[d.getMonth()] === _proj.month && d.getFullYear() === Number(_proj.year);
                });
            }
        } else if (_folder) {
            const folderProjIds = new Set(_projs.filter(p => p.folderId === _folder.id).map(p => p.id));
            entries = _allPay.filter(p => folderProjIds.has(p.projectId));
        } else {
            entries = _allPay.slice();
        }

        if (!entries.length) {
            alert('No payroll entries found. Please select a project or folder with payroll data.');
            return;
        }

        const project = _proj;
        const folder  = project && project.folderId
            ? _folders.find(f => f.id === project.folderId) || null
            : (_folder || null);
        const periodLabel = project ? (project.month + ' ' + project.year) : 'All Periods';
        const projectName = folder ? folder.name : (project ? (project.month + ' ' + project.year) : 'Labor & Payroll');

        const bizName = _defaults.businessName    || "DAC's Building Design Services";
        const bizTin  = _defaults.businessTin     || '—';
        const bizAddr = _defaults.businessAddress || '—';
        const pd      = _defaults.paymentDetails  || {};

        const fmt = n => '&#8369;&nbsp;' + Number(n || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        const esc = s => String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
        const fmtDate = d => { if (!d) return '—'; try { return new Date(d).toLocaleDateString('en-PH',{year:'numeric',month:'short',day:'numeric'}); } catch(e){ return d; } };

        // Group by role
        const roleGroups = {};
        entries.forEach(p => {
            const r = p.role || 'General';
            if (!roleGroups[r]) roleGroups[r] = [];
            roleGroups[r].push(p);
        });

        let itemRows = '', rowNum = 0;
        let grandTotal = 0;
        Object.entries(roleGroups).forEach(([role, workers]) => {
            itemRows += `<tr style="background:#f1f5f9;"><td colspan="6" style="padding:7px 10px;font-size:11px;font-weight:700;color:#1e3a5f;letter-spacing:.5px;text-transform:uppercase;">${esc(role)}</td></tr>`;
            workers.forEach(p => {
                rowNum++;
                grandTotal += (p.totalSalary || 0);
                itemRows += `<tr>
                    <td style="text-align:center;">${rowNum}</td>
                    <td>${esc(p.workerName || '—')}</td>
                    <td style="text-align:center;">${fmtDate(p.paymentDate)}</td>
                    <td style="text-align:center;">${p.daysWorked || 0}</td>
                    <td style="text-align:right;">${fmt(p.dailyRate)}</td>
                    <td style="text-align:right;font-weight:600;">${fmt(p.totalSalary)}</td>
                </tr>`;
            });
        });

        // Payment mode: Cash · E-wallet · Bank · Check. Reads _defaults.paymentDetails.
        // Existing data used method 'gcash' → treated as an E-wallet (provider GCash).
        // (Original rendering — the form-style mode line is WORKER STATEMENT only.)
        const _pdRow = (l, v) => `<div><span class="lbl">${l}: </span><span class="val">${esc(v || '—')}</span></div>`;
        const payBlock = (function () {
            const m = (pd.method || 'bank').toLowerCase();
            if (m === 'cash') {
                return _pdRow('Mode of Payment', 'Cash');
            }
            if (m === 'ewallet' || m === 'gcash' || m === 'e-wallet') {
                const provider = pd.ewalletProvider || (m === 'gcash' ? 'GCash' : '');
                return _pdRow('Mode of Payment', 'E-wallet')
                     + _pdRow('Provider', provider)
                     + _pdRow('Number', pd.ewalletNumber || pd.gcashNumber)
                     + _pdRow('Account Name', pd.ewalletName || pd.gcashName);
            }
            if (m === 'check' || m === 'cheque') {
                return _pdRow('Mode of Payment', 'Check')
                     + _pdRow('Bank', pd.checkBank || pd.bank)
                     + _pdRow('Check No.', pd.checkNumber)
                     + _pdRow('Payee', pd.checkPayee || pd.accountName);
            }
            // default: bank
            return _pdRow('Mode of Payment', 'Bank Transfer')
                 + _pdRow('Bank', pd.bank)
                 + _pdRow('Account No.', pd.accountNo)
                 + _pdRow('Account Name', pd.accountName)
                 + (pd.branch ? _pdRow('Branch', pd.branch) : '');
        })();

        const invoiceNo = await _generateInvoiceNo();
        const today = new Date().toLocaleDateString('en-PH',{year:'numeric',month:'long',day:'numeric'});
        const logoHtml = _buildLogoHtml(_defaults.logos);

        const w = window.open('','_blank','width=870,height=1100');
        if (!w) { alert('Please allow pop-ups to print the invoice.'); return; }

        w.document.write(`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Receipt of Payment — ${esc(projectName)}</title>
<style>
* { box-sizing:border-box; margin:0; padding:0; }
body { font-family:Arial,Helvetica,sans-serif; font-size:13px; color:#111; background:#f5f5f5; }
/* Column flex + margin-top:auto on .footer — same footer pinning as the sales
   invoice sheet above; see the comment there. */
.page { width:210mm; min-height:297mm; margin:20px auto; padding:18mm 16mm 14mm; background:#fff; box-shadow:0 2px 12px rgba(0,0,0,.12);
        display:flex; flex-direction:column; }
.page > * { flex-shrink:0; }
.inv-header { display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:22px; }
.inv-biz h1 { font-size:20px; font-weight:800; color:#1a1a2e; }
.inv-biz p  { font-size:12px; color:#555; margin-top:4px; line-height:1.5; }
.inv-title-block { text-align:right; }
.inv-title-block h2 { font-size:22px; font-weight:800; color:#1e3a5f; letter-spacing:2px; }
.inv-title-block .inv-sub { font-size:13px; font-weight:600; color:#7c3aed; margin-top:4px; }
.inv-meta { margin-top:8px; font-size:12px; color:#444; line-height:1.8; }
.inv-meta strong { color:#111; }
.bill-row { display:flex; gap:32px; margin-bottom:18px; padding:14px 0; border-top:2.5px solid #1e3a5f; border-bottom:1px solid #e5e7eb; }
.bill-to h4 { font-size:10px; font-weight:700; color:#6b7280; letter-spacing:1.5px; text-transform:uppercase; margin-bottom:6px; }
.bill-to .name { font-size:15px; font-weight:700; color:#1a1a2e; margin-bottom:3px; }
.bill-to p { font-size:12px; color:#555; line-height:1.5; }
table.items { width:100%; border-collapse:collapse; margin-bottom:14px; }
table.items thead tr { background:#fff; color:#111; border-bottom:2px solid #111; }
table.items thead th { padding:9px 10px; font-size:11px; font-weight:700; text-align:left; letter-spacing:.4px; }
table.items tbody tr:nth-child(even):not(.role-header) { background:#f8fafc; }
table.items tbody td { padding:8px 10px; border-bottom:1px solid #e9ecef; vertical-align:top; font-size:12px; }
.totals-wrap { display:flex; justify-content:flex-end; margin-bottom:20px; }
table.totals { width:280px; border-collapse:collapse; font-size:13px; }
table.totals td { padding:6px 10px; }
table.totals td:first-child { color:#555; }
table.totals td:last-child { text-align:right; font-weight:600; color:#111; }
table.totals tr.grand td { font-size:15px; font-weight:800; color:#111; background:#fff; border-top:2px solid #111; border-bottom:2px solid #111; padding:10px 12px; }
.pay-box { background:#f1f5f9; border-radius:8px; padding:13px 16px; margin-bottom:18px; }
.pay-box h4 { font-size:10px; font-weight:700; color:#6b7280; letter-spacing:1.5px; text-transform:uppercase; margin-bottom:10px; }
.pay-grid { display:grid; grid-template-columns:1fr 1fr; gap:5px 24px; font-size:12px; }
.pay-grid .lbl { color:#6b7280; }
.pay-grid .val { font-weight:600; color:#111; }
.sig-row { display:flex; justify-content:space-between; margin-top:36px; }
.sig-block { text-align:center; width:180px; }
.sig-line { border-top:1px solid #374151; padding-top:6px; font-size:11px; color:#6b7280; }
.footer { text-align:center; margin-top:auto; font-size:10px; color:#9ca3af; border-top:1px solid #e5e7eb; padding-top:10px; }
.sig-row { margin-bottom:24px; }
@media print { body{background:#fff;} .page{margin:0;box-shadow:none;width:100%;padding:14mm 14mm 12mm;} @page{size:A4 portrait;margin:0;} input{border:none!important;outline:none!important;-webkit-appearance:none;} }
</style>
</head>
<body>
<div class="page">
  ${logoHtml}
  <div class="inv-header">
    <div class="inv-biz">
      <h1>${esc(bizName)}</h1>
      <p>${esc(bizAddr)}</p>
    </div>
    <div class="inv-title-block">
      <h2>RECEIPT OF PAYMENT</h2>
      <div class="inv-sub">Labor &amp; Payroll</div>
      <div class="inv-meta">
        Invoice No: <strong>${esc(invoiceNo)}</strong><br>
        Date: <strong>${esc(today)}</strong>
      </div>
    </div>
  </div>
  <div class="bill-row">
    <div class="bill-to">
      <h4>Project</h4>
      <div class="name">${esc(projectName)}</div>
      <p>Billing Period: ${esc(periodLabel)}</p>
    </div>

  </div>
  <table class="items">
    <thead>
      <tr>
        <th style="width:28px;">#</th>
        <th>Worker Name</th>
        <th style="width:110px;text-align:center;">Payment Date</th>
        <th style="width:55px;text-align:center;">Days</th>
        <th style="width:110px;text-align:right;">Daily Rate</th>
        <th style="width:120px;text-align:right;">Total Salary</th>
      </tr>
    </thead>
    <tbody>${itemRows}</tbody>
  </table>
  <div class="totals-wrap">
    <table class="totals">
      <tr><td>Total Workers</td><td>${entries.length}</td></tr>
      <tr class="grand"><td>TOTAL LABOR COST</td><td>${fmt(grandTotal)}</td></tr>
    </table>
  </div>
  <div class="pay-box">
    <h4>Payment Details</h4>
    <div class="pay-grid">${payBlock}</div>
  </div>
  <div class="sig-row">
    <div class="sig-block"><div class="sig-line">Prepared by</div></div>
    <div class="sig-block"><div class="sig-line">Received by</div></div>
    <div class="sig-block"><div class="sig-line">Approved by</div></div>
  </div>
  <div class="footer">${esc(bizName)} &bull; ${esc(bizAddr)}</div>
</div>
${window.dacsStatementPrintScript()}
</body>
</html>`);
        w.document.close();
    };

    async function _generateInvoiceNo() {
        const now    = new Date();
        const prefix = `INV-${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}-`;
        const same   = _invoices.filter(i => (i.invoiceNo || '').startsWith(prefix));
        const maxSeq = same.reduce((max, i) => {
            const seq = parseInt((i.invoiceNo || '').slice(prefix.length)) || 0;
            return Math.max(max, seq);
        }, 0);
        return prefix + String(maxSeq + 1).padStart(3, '0');
    }

})();
