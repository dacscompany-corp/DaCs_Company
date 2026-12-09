// ════════════════════════════════════════════════════════════════════
// Site Supervisor Daily Report (0130) — the ONLY file that calls the sr_*
// server functions and touches the siteReports/ photo folder. Screens
// (site-report-phone.js, daily-reports-admin.js) go through window.SiteReportData.
//
// Every function is async: it calls sbClient.rpc with the SQL parameter names,
// throws the server's error object as-is (SiteReportCore.errorText reads its
// message / code) and returns data. Outside the money model: no peso here.
// ════════════════════════════════════════════════════════════════════
(function (root) {
    'use strict';

    async function call(name, args) {
        const { data, error } = await sbClient.rpc(name, args || {});
        if (error) throw error;
        return data;
    }

    const api = {
        newOp() { return crypto.randomUUID(); },

        // ── Supervisor ──
        home() { return call('sr_home'); },
        start(system, projectId) { return call('sr_report_start', { p_system: system, p_project: projectId }); },
        send(op, system, projectId, body) {
            return call('sr_report_send', { p_op: op, p_system: system, p_project: projectId, p_body: body });
        },
        report(id) { return call('sr_report_get', { p_report: id }); },
        myHistory(before) { return call('sr_my_history', { p_before: before }); },
        raiseNeed(op, system, projectId, n) {
            n = n || {};
            return call('sr_need_raise', {
                p_op: op, p_system: system, p_project: projectId,
                p_type: n.type, p_title: n.title, p_needed_by: n.neededBy, p_note: n.note, p_photo: n.photo
            });
        },
        cancelNeed(op, needId) { return call('sr_need_cancel', { p_op: op, p_need: needId }); },

        // ── Office ──
        day(day, full) { return call('sr_day', { p_day: day, p_full: full }); },
        needsBoard() { return call('sr_needs_board'); },
        takeNeed(op, id) { return call('sr_need_take', { p_op: op, p_need: id }); },
        needDone(op, id, reply) { return call('sr_need_done', { p_op: op, p_need: id, p_reply: reply }); },
        needCant(op, id, reason) { return call('sr_need_cant', { p_op: op, p_need: id, p_reason: reason }); },
        reply(op, reportId, text) { return call('sr_reply', { p_op: op, p_report: reportId, p_text: text }); },
        supervisorList() { return call('sr_supervisor_list'); },
        assignSite(op, userId, system, projectId) {
            return call('sr_assign_site', { p_op: op, p_user: userId, p_system: system, p_project: projectId });
        },
        unassignSite(op, system, projectId) {
            return call('sr_unassign_site', { p_op: op, p_system: system, p_project: projectId });
        },
        setDueTime(hhmm) { return call('sr_set_due_time', { p_time: hhmm }); },
        // The report email list (0132; main owner only).
        emailSetup() { return call('sr_get_email_setup'); },
        setEmailTo(list) { return call('sr_set_email_to', { p_emails: list }); },

        // ── Push (subscriptionJson = PushSubscription.toJSON()) ──
        pushSave(subscriptionJson, kind) {
            const s = subscriptionJson || {};
            const k = s.keys || {};
            return call('sr_push_save', { p_endpoint: s.endpoint, p_p256dh: k.p256dh, p_auth: k.auth, p_kind: kind });
        },
        pushRemove(endpoint, kind) { return call('sr_push_remove', { p_endpoint: endpoint, p_kind: kind }); },
        pushHas(endpoint, kind) { return call('sr_push_has', { p_endpoint: endpoint, p_kind: kind }); },

        // ── Photos (uploads bucket, siteReports/ folder) ──
        async uploadPhoto(owner, system, projectId, file) {
            const blob = await DacsReceipts.compressToBlob(file);
            const path = root.SiteReportCore.photoPath(owner, system, projectId, crypto.randomUUID());
            const { error } = await sbClient.storage.from('uploads').upload(path, blob, { contentType: 'image/jpeg', upsert: false });
            if (error) throw error;
            return path;
        },
        async signedUrl(path) {
            const { data, error } = await sbClient.storage.from('uploads').createSignedUrl(path, 600);
            if (error) throw error;
            return data.signedUrl;
        }
    };

    root.SiteReportData = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
