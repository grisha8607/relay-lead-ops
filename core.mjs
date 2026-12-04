export const stages = ['New', 'In review', 'Approved'];
export const samples = [
  ['Maya Brooks','Website inquiry','Hi! We need a modern website for a dental clinic. Our budget is $800 and we would like to launch in 2 weeks. Can you also add an appointment form?'],
  ['Owen Patel','CRM automation','Could you automate routing new leads into our CRM? We currently copy everything from email by hand. Our budget is $1,200.'],
  ['Nina Martins','Mobile application','We need a mobile app for our Pilates studio. A basic prototype should be ready by March 15.'],
  ['Leo Kim','API integration','Looking for help with a product API integration. Could you connect our inventory feed to the storefront?']
];

export function analyze(message) {
  const categories = [
    [/crm|automat/i, 'Workflow automation'],
    [/mobile|ios|android/i, 'Mobile application'],
    [/api|integrat/i, 'API integration'],
    [/website|landing page|storefront/i, 'Web development']
  ];
  const category = categories.find(([pattern]) => pattern.test(message))?.[1] ?? 'General inquiry';
  const budget = message.match(/(?:USD\s*|\$|€|£)\s*\d[\d,]*(?:\.\d{1,2})?/i)?.[0] ?? '';
  const deadline = message.match(/\b(?:in|within)\s+\d+\s+(?:business\s+)?(?:days?|weeks?|months?)\b|\bby\s+(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{1,2}\b/i)?.[0] ?? '';
  return {category, budget, deadline};
}

export function prepareDraft(name, details) {
  const questions = [];
  if (!details.budget) questions.push('the budget range');
  if (!details.deadline) questions.push('the target launch date');
  questions.push('the must-have features');
  const last = questions.pop();
  const request = questions.length ? questions.join(', ') + ' and ' + last : last;
  return 'Hi ' + name.split(/\s+/)[0] + ',\n\nThanks for sharing your project. Could you tell me more about ' + request + '? I can then suggest a scope and next steps.\n\nBest,\nStudio team';
}

export function createLead({name, email = '', message, source = 'Web form', subject = ''}) {
  name = String(name ?? '').trim();
  message = String(message ?? '').trim();
  email = String(email).trim();
  if (!name || name.length > 80 || !message || message.length > 5000 || email.length > 160) {
    throw new Error('Provide a name and a message within the field limits.');
  }
  const analysis = analyze(message);
  return {id:crypto.randomUUID(), name, email, message, source, subject:subject || analysis.category,
    status:'New', analysis, draft:prepareDraft(name, analysis), events:[event('Lead received')]};
}

export function event(label) {
  return {label, at:new Date().toISOString()};
}

export function revise(lead, action, draft) {
  if (typeof draft !== 'string' || draft.length > 5000) throw new Error('Draft exceeds the field limit.');
  if (action === 'approve' && !draft.trim()) throw new Error('Write a draft before approving it.');
  if (!['save','approve','reopen'].includes(action)) throw new Error('Unknown action.');
  if ((lead.status === 'Approved') !== (action === 'reopen')) throw new Error('Lead status changed. Reload the workspace.');
  const status = {save:'In review', approve:'Approved', reopen:'In review'}[action];
  const label = {save:'Draft saved for review', approve:'Draft approved', reopen:'Lead reopened'}[action];
  return {...lead, draft, status, events:[...lead.events,event(label)]};
}

export function seed() {
  return samples.map(([name,subject,message], index) => {
    const lead = createLead({name,subject,message,source:index === 1 ? 'Telegram sample' : 'Web form sample'});
    return index === 2 ? revise(lead,'save',lead.draft) : index === 3 ? revise(lead,'approve',lead.draft) : lead;
  });
}
