// ════════════════════════════════════════════════════════════════════
// COMPANY BRANCH PROJECTS (migration 0152) — window.CompanyBranch
//
// Some Project Management jobs are the company's and the partners' own branches (Los
// Churreros MCU, Los Churreros Crossroad). Nobody is billed for them: they record and
// show COSTS ONLY. The owner marks one with a switch on the project form.
//
// This file is the one answer to "is this a branch?", for every screen. It is never a
// guess: real client jobs also have no budget yet, or no client email.
// Spec: docs/superpowers/specs/2026-12-28-company-branch-projects-design.md
// ════════════════════════════════════════════════════════════════════
(function () {
    'use strict';

    const is = (p) => !!p && p.isBranch === true;
    const branches   = (list) => (list || []).filter(is);
    const clientJobs = (list) => (list || []).filter(p => !is(p));

    // What the person a job is for is called on its screens and papers.
    const who = (p) => (is(p) ? 'Branch owner' : 'Client');

    // The database's own refusals (cproj_branch_guard) in plain words; '' for anything else.
    function refusal(message) {
        const m = String(message || '');
        if (m.includes('BRANCH_OWNER_ONLY')) return 'Only an owner account can change Company branch.';
        if (m.includes('BRANCH_CLOSED'))     return 'This job is closed. Reopen it first, then change Company branch.';
        return '';
    }

    window.CompanyBranch = { is, branches, clientJobs, who, refusal };
})();
