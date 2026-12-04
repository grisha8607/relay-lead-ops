import {createLead, revise, seed} from './core.mjs';
import {previewAgent,recordAgentResult} from './agent.mjs';
const get = id => document.getElementById(id);
const storageKey = 'relay-workspace-v1';
let leads = [], selected, filter = 'all', online = false;
const params = new URLSearchParams(location.search);
const local = params.get('demo') === '1' || location.hostname.endsWith('.github.io');
const notice = message => { get('notice').textContent = message; };

function node(tag, content, className) {
  const element = document.createElement(tag);
  if (content !== undefined) element.textContent = content;
  if (className) element.className = className;
  return element;
}

async function request(path, data) {
  const response = await fetch('./api/' + path, data === undefined ? {} : {
    method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(data)
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Request failed.');
  return result;
}

function persist() {
  try { localStorage.setItem(storageKey, JSON.stringify(leads)); }
  catch { notice('Browser storage is unavailable. Changes last for this session.'); }
}

function button(label, action, primary = false) {
  const element = node('button',label,primary ? 'primary' : undefined);
  element.type = 'button';
  element.onclick = action;
  return element;
}

function render() {
  const search = get('search').value.toLowerCase().trim();
  const visible = leads.filter(item => (filter === 'all' || filter === item.status) &&
    [item.name,item.subject,item.message].some(value => value.toLowerCase().includes(search)));
  selected = visible.find(item => item.id === selected)?.id ?? visible[0]?.id;
  get('metric-all').textContent = get('nav-count').textContent = leads.length;
  const approved = leads.filter(item => item.status === 'Approved').length;
  get('metric-open').textContent = leads.length - approved;
  get('metric-approved').textContent = approved;
  for (const control of document.querySelectorAll('[data-filter]')) control.setAttribute('aria-pressed',String(control.dataset.filter === filter));
  get('rows').replaceChildren(...visible.map(item => {
    const row = button('', () => { selected = item.id; render(); });
    row.className = 'lead';
    row.setAttribute('aria-current',String(item.id === selected));
    const text = node('span',undefined,'lead-text');
    text.append(node('strong',item.name),node('small',item.subject),status(item));
    row.append(node('span',item.name.split(/\s+/).slice(0,2).map(part => part[0]).join('').toUpperCase(),'avatar'),text);
    return row;
  }));
  if (!visible.length) get('rows').append(node('p','No matching leads.','empty'));
  renderDetail(visible.find(item => item.id === selected));
}

const status = item => node('span',item.status,'pill' + (item.status === 'In review' ? ' review' : ''));

function renderDetail(item) {
  const panel = get('detail');
  panel.replaceChildren();
  if (!item) {
    panel.append(node('p','Select or add a lead to review its details.','empty'));
    return;
  }
  const top = node('div',undefined,'detail-top');
  const title = node('div');
  title.append(node('h2',item.subject),node('p',item.name + ' · ' + item.source));
  top.append(title,status(item));
  const body = node('div',undefined,'detail-body');
  const original = node('article',undefined,'box');
  original.append(node('h3','Original request'),node('p',item.message));
  const structured = node('article',undefined,'box');
  structured.append(node('h3','Extracted details'));
  const fields = node('div',undefined,'fields');
  for (const [label,value] of Object.entries(item.analysis)) {
    const field = node('span');
    field.append(node('small',label[0].toUpperCase()+label.slice(1)),node('strong',value || 'Missing'));
    fields.append(field);
  }
  structured.append(fields);
  body.append(original,structured);

  const agentPanel = node('section',undefined,'agent-panel');
  const agentHeading = node('h3','Agent workspace');
  const mode = item.agent?.mode === 'model' ? 'Local model' : item.agent ? 'Rules preview' : 'Ready to analyze';
  const descriptor = node('p',item.agent ? item.agent.summary :
    'Extract project details and prepare a reply for review.');
  const agentActions = node('div',undefined,'actions');
  if (item.status !== 'Approved') agentActions.append(button(online ? 'Analyze request' : 'Run agent preview',async event => {
    const trigger = event.currentTarget;
    if (input.value !== item.draft) {
      notice('Save your current edits before running analysis.');
      return;
    }
    const controls = [trigger,input,...actions.querySelectorAll('button')];
    controls.forEach(control => control.disabled = true);
    notice('Analyzing request…');
    try {
      const updated = online ? await request('leads/' + item.id + '/analyze',{}) :
        recordAgentResult(item,previewAgent(item),'preview');
      leads = leads.map(lead => lead.id === updated.id ? updated : lead);
      if (!online) persist();
      render();
      notice(updated.agent.mode === 'model' ? 'Model analysis ready for review.' : 'Rules preview ready for review.');
    } catch (error) { notice(error.message); }
    finally { controls.forEach(control => control.disabled = false); }
  },true));
  agentPanel.append(agentHeading,node('small',mode),descriptor,agentActions);
  const draft = node('section',undefined,'draft');
  const headline = node('h3','Reply draft');
  headline.id = 'draft-label';
  const input = node('textarea');
  input.setAttribute('aria-labelledby',headline.id);
  input.value = item.draft;
  input.maxLength = 5000;
  input.readOnly = item.status === 'Approved';
  const actions = node('div',undefined,'actions');
  const update = action => async () => {
    const controls = [...actions.querySelectorAll('button')];
    controls.forEach(control => control.disabled = true);
    try {
      const updated = online ? await request('leads/' + item.id,{action,draft:input.value}) : revise(item,action,input.value);
      leads = leads.map(lead => lead.id === updated.id ? updated : lead);
      if (!online) persist();
      render();
      notice(updated.events.at(-1).label + '.');
    } catch (error) {
      notice(error.message);
    } finally { controls.forEach(control => control.disabled = false); }
  };
  if (input.readOnly) actions.append(button('Reopen',update('reopen')),button('Copy reply',async () => {
    try { await navigator.clipboard.writeText(input.value); notice('Reply copied.'); }
    catch { input.select(); notice('Select and copy the reply manually.'); }
  },true));
  else actions.append(button('Save for review',update('save')),button('Approve draft',update('approve'),true));
  draft.append(headline,input,actions);
  const history = node('section',undefined,'history');
  const list = node('ul');
  for (const entry of [...item.events].reverse()) {
    list.append(node('li',entry.label + ' · ' + new Date(entry.at).toLocaleString()));
  }
  history.append(node('h3','Activity'),list);
  panel.append(top,body,agentPanel,draft,history);
}

async function initialize() {
  if (!local) {
    try { leads = await request('leads'); online = true; }
    catch { notice('Server unavailable. Using browser demo.'); }
  }
  if (!online) {
    try { leads = JSON.parse(localStorage.getItem(storageKey)) ?? seed(); }
    catch { leads = seed(); }
  }
  get('mode').textContent = online ? 'Connected workspace' : 'Browser demo';
  render();
}
for (const control of document.querySelectorAll('[data-filter]')) control.onclick = () => { filter = control.dataset.filter; render(); };
get('search').oninput = render;
get('new').onclick = () => get('dialog').showModal();
get('cancel').onclick = () => get('dialog').close();
get('intake').onsubmit = async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const submit = form.querySelector('button[type="submit"],button.primary');
  submit.disabled = true;
  try {
    const data = Object.fromEntries(new FormData(form));
    const lead = online ? await request('leads',data) : createLead(data);
    leads.unshift(lead);
    if (!online) persist();
    selected = lead.id;
    filter = 'all';
    get('search').value = '';
    get('dialog').close();
    form.reset();
    render();
    notice('Lead added.');
  } catch (error) { notice(error.message); }
  finally { submit.disabled = false; }
};
await initialize();

