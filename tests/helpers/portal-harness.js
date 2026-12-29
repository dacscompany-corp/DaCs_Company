// Runs the live Project Control components without a browser: the slice of
// js/portal-app.compiled.js before PortalApp, a tiny React, and helpers to read what was drawn.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
// The portal reads the allocation engine AND the finance labelling layer as globals.
const allocation = { ...require('../../js/billing-allocation.js'), ...require('../../js/project-finance.js') };
const source = fs.readFileSync(path.join(__dirname, '../../js/portal-app.compiled.js'), 'utf8');
const start = source.indexOf('const peso =');
const end = source.indexOf('function PortalApp()');
assert(start >= 0 && end > start, 'SLICE NOT FOUND: update Project Control test extraction markers');

function harness(role) {
  let states = {}, index = 0;
  const downloads = [], popups = [], calls = [];
  const window = { currentUserRole: role, localStorage: { getItem: () => null },
    open: () => { const popup = { html: '', document: {
      write: html => { popup.html += html; }, close() {}
    }, print() {} }; popups.push(popup); return popup; },
    openExpModal: id => calls.push(id), openEditExpenseModal: id => calls.push(id),
    openEditPayrollModal: id => calls.push(id),
    printWorkerLaborSOA: () => calls.push('soa'),
    printSinglePayrollInvoice: () => calls.push('invoice'),
    eiRender: () => calls.push('inbox'), lcWorkerContracts: () => []
  };
  const React = {
    Fragment: 'fragment',
    createElement: (type, props, ...children) => ({ type, props: { ...props }, children }),
    useState: initial => {
      const key = index++;
      if (!(key in states)) states[key] = typeof initial === 'function' ? initial() : initial;
      return [states[key], value => { states[key] = typeof value === 'function' ? value(states[key]) : value; }];
    },
    useMemo: fn => fn(), useCallback: fn => fn, useRef: initial => ({ current: initial }), useEffect() {}
  };
  const document = {
    createElement: () => ({ click() {}, remove() {} }),
    body: { appendChild() {}, removeChild() {} }
  };
  const URL = { createObjectURL: blob => { downloads.push(blob); return 'blob:test'; }, revokeObjectURL() {} };
  const names = ['FoldersGrid', 'PageHead', 'KPIStrip', 'ProjectLedger', 'NeedsAction', 'CostBudget', 'BillingBudgets', 'OtherPages',
    'RecentEntries', 'ContractRollup', 'OverheadDrill', 'BillingPeriodsDrill', 'AdditionalWorksDrill',
    'LaborDrill', 'MaterialDrill', 'ItemDetailsModal', 'DocPill', 'LazyReceiptThumb',
    'ExpenseInboxMount', 'openAddEntry', 'openRowSupportingDocs',
    'OjtStrip', '_ojt', '_ojtView'];
  const api = new Function('React', 'window', 'document', 'URL', 'Blob', 'setTimeout',
    ...Object.keys(allocation), source.slice(start, end) + '\nreturn {' + names.join(',') + '};')(
      React, window, document, URL, Blob, () => {}, ...Object.values(allocation));
  function expand(node) {
    if (Array.isArray(node)) return node.map(expand);
    if (!node || typeof node !== 'object') return node;
    if (typeof node.type === 'function') {
      const saved = states, savedIndex = index;
      states = {}; index = 0;
      const result = expand(node.type({ ...node.props, children: node.children }));
      states = saved; index = savedIndex;
      return result;
    }
    return { ...node, children: node.children.map(expand) };
  }
  const render = (name, props, overrides = {}) => {
    states = { ...overrides }; index = 0;
    return expand(api[name](props));
  };
  return { render, api, window, downloads, popups, calls };
}
function nodes(tree) {
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  if (!tree || typeof tree !== 'object') return [];
  return [tree, ...nodes(tree.children)];
}
function text(tree) {
  if (Array.isArray(tree)) return tree.map(text).join(' ');
  if (!tree || typeof tree === 'boolean') return '';
  return typeof tree === 'object' ? text(tree.children) : String(tree);
}
function button(tree, label) {
  return nodes(tree).find(n => n.type === 'button' && (text(n).trim() === label || n.props.title === label || n.props['aria-label'] === label));
}
// A button that carries a second line under its name ("Add a file" + what it does).
function choice(tree, label) {
  return button(tree, label) || nodes(tree).find(n => n.type === 'button' && text(n.children[0]).trim() === label);
}
module.exports = { source, end, harness, nodes, text, button, choice };
