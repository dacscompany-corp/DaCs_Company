// ════════════════════════════════════════════════════════════
// PAYMENT QR CODES (Admin)
// The GCash and bank QR codes every client sees when paying
// (settings/paymentQR). Opened from Project Management > Projects.
// The Payment Requests screen this came from was removed on 25 Dec 2026 (owner).
// ════════════════════════════════════════════════════════════

(function () {
    'use strict';

    let _qrSettings = null;   // cached from settings/paymentQR

    async function _loadQRSettings() {
        try {
            const snap = await db.collection('settings').doc('paymentQR').get();
            _qrSettings = snap.exists ? snap.data() : {};
            _renderQRSettingsPreview();
        } catch (e) {
            console.warn('Payment QR: could not load QR settings', e);
            _qrSettings = {};
        }
    }

    function _renderQRSettingsPreview() {
        const gcashImg  = document.getElementById('prQSGcashCurrent');
        const gcashNone = document.getElementById('prQSGcashNone');
        const bankImg   = document.getElementById('prQSBankCurrent');
        const bankNone  = document.getElementById('prQSBankNone');
        const hasGcash  = !!_qrSettings?.gcashQrBase64;
        const hasBank   = !!_qrSettings?.bankQrBase64;
        if (gcashImg)  { gcashImg.src = _qrSettings?.gcashQrBase64 || ''; gcashImg.style.display = hasGcash ? 'block' : 'none'; }
        if (gcashNone) { gcashNone.style.display = hasGcash ? 'none' : 'block'; }
        if (bankImg)   { bankImg.src  = _qrSettings?.bankQrBase64  || ''; bankImg.style.display  = hasBank  ? 'block' : 'none'; }
        if (bankNone)  { bankNone.style.display  = hasBank  ? 'none' : 'block'; }
    }

    window.prOpenQRSettings = function () {
        const modal = document.getElementById('prQRSettingsModal');
        if (!modal) return;
        // Reset file inputs and new previews
        const gcashFile = document.getElementById('prQSGcashFile');
        const bankFile  = document.getElementById('prQSBankFile');
        if (gcashFile) gcashFile.value = '';
        if (bankFile)  bankFile.value  = '';
        const gcashNew = document.getElementById('prQSGcashNewPreview');
        const bankNew  = document.getElementById('prQSBankNewPreview');
        if (gcashNew) { gcashNew.src = ''; gcashNew.style.display = 'none'; }
        if (bankNew)  { bankNew.src  = ''; bankNew.style.display  = 'none'; }
        const errDiv = document.getElementById('prQSError');
        if (errDiv) { errDiv.style.display = 'none'; errDiv.textContent = ''; }
        if (_qrSettings) _renderQRSettingsPreview();
        modal.style.display = 'flex';
        _loadQRSettings();   // shows the codes in use now
        if (typeof lucide !== 'undefined') lucide.createIcons();
    };

    window.prCloseQRSettings = function () {
        const modal = document.getElementById('prQRSettingsModal');
        if (modal) modal.style.display = 'none';
    };

    window.prPreviewQRNew = function (input, imgId) {
        const file = input.files && input.files[0];
        const img  = document.getElementById(imgId);
        if (!img) return;
        if (file) {
            const reader = new FileReader();
            reader.onload = e => { img.src = e.target.result; img.style.display = 'block'; };
            reader.readAsDataURL(file);
        } else {
            img.src = ''; img.style.display = 'none';
        }
    };

    window.prSaveQRSettings = async function () {
        const btn    = document.getElementById('prQSSaveBtn');
        const errDiv = document.getElementById('prQSError');
        function showErr(msg) { if (errDiv) { errDiv.textContent = msg; errDiv.style.display = 'block'; } }
        function clearErr()   { if (errDiv) { errDiv.style.display = 'none'; errDiv.textContent = ''; } }
        clearErr();

        const gcashFile = document.getElementById('prQSGcashFile')?.files?.[0];
        const bankFile  = document.getElementById('prQSBankFile')?.files?.[0];

        if (!gcashFile && !bankFile) {
            return showErr('Select at least one QR image to update.');
        }

        if (btn) { btn.disabled = true; btn.textContent = 'Saving…'; }

        try {
            const updates = { updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
                              updatedBy: auth.currentUser?.email || '' };
            if (gcashFile) updates.gcashQrBase64 = await _compressToBase64(gcashFile, 500, 0.82);
            if (bankFile)  updates.bankQrBase64  = await _compressToBase64(bankFile,  500, 0.82);

            await db.collection('settings').doc('paymentQR').set(updates, { merge: true });

            // Update cache
            _qrSettings = { ..._qrSettings, ...updates };
            _renderQRSettingsPreview();

            // Reset file inputs
            const gf = document.getElementById('prQSGcashFile');
            const bf = document.getElementById('prQSBankFile');
            if (gf) gf.value = '';
            if (bf) bf.value = '';
            const gn = document.getElementById('prQSGcashNewPreview');
            const bn = document.getElementById('prQSBankNewPreview');
            if (gn) { gn.src = ''; gn.style.display = 'none'; }
            if (bn) { bn.src = ''; bn.style.display = 'none'; }

            prCloseQRSettings();
        } catch (e) {
            console.error('Payment QR: save QR error', e);
            showErr('Error saving QR: ' + e.message);
        } finally {
            if (btn) { btn.disabled = false; btn.textContent = 'Save QR Codes'; }
        }
    };

    function _compressToBase64(file, maxPx, quality) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onerror = reject;
            reader.onload = e => {
                const img = new Image();
                img.onerror = reject;
                img.onload = () => {
                    let w = img.width, h = img.height;
                    if (w > maxPx || h > maxPx) {
                        if (w > h) { h = Math.round(h * maxPx / w); w = maxPx; }
                        else       { w = Math.round(w * maxPx / h); h = maxPx; }
                    }
                    const canvas = document.createElement('canvas');
                    canvas.width = w; canvas.height = h;
                    canvas.getContext('2d').drawImage(img, 0, 0, w, h);
                    resolve(canvas.toDataURL('image/jpeg', quality));
                };
                img.src = e.target.result;
            };
            reader.readAsDataURL(file);
        });
    }

})();
