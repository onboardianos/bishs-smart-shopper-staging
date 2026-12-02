// Save Progress overlays (v5 frames). The store list still comes from the staging picker rules.
import { useEffect, useState } from 'react';
import { loadAnswers } from '../answers';
import { loadZips } from '../steps/inventory';
import { signOutShopper, submitCustomerProfile, asSaveAuthError } from './submitProfile';
import { loadProfile } from './profile';
import { loadStepZip, rememberStepZip } from './stores';
import { nearestStoreForZip } from './zipStore';
import { Action, Banner, Commit, Dialog, Field, Tag, VIcon } from './v5ui';
import type { SavePhase } from './SaveFlow';

const emailOk = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);
export function V5Save({ phase, pins, saved, onPhase }: { phase: SavePhase; pins: string[]; saved: string[]; onPhase: (p: SavePhase) => void }) {
  if (!phase) return null;
  // Sign-in code, resend, and email-link confirm are not part of seeing matches.
  if (phase === 'save-loading' || phase === 'save-link' || phase === 'save-code' || phase === 'save-code-wrong' || phase === 'save-code-expired') return null;
  if (phase === 'save-merge') return <SaveMerge onPhase={onPhase} />;
  if (phase === 'save-success') return <SaveSuccess onPhase={onPhase} />;
  return <SaveForm phase={phase} pins={pins} saved={saved} onPhase={onPhase} />;
}

function closeToResults(onPhase: (p: SavePhase) => void) {
  const s = new URLSearchParams(location.search);
  s.delete('state');
  s.delete('save');
  if (s.get('screen') === 'unlock') s.set('screen', 'results');
  const str = s.toString();
  history.pushState(null, '', `${location.pathname}${str ? `?${str}` : ''}`);
  onPhase('');
}

function goWelcome() {
  location.href = `${location.pathname}?state=welcome`;
}

function go(phase: SavePhase, onPhase: (p: SavePhase) => void) {
  const s = new URLSearchParams(location.search);
  if (s.get('screen') === 'unlock') s.set('screen', 'results');
  s.set('state', phase);
  history.pushState(null, '', `${location.pathname}?${s.toString()}`);
  onPhase(phase);
}

const FORM_MSG_KEY = 'ss-save-form-msg';

function readFormMsg(): { net: boolean; msg: string } {
  try {
    const raw = sessionStorage.getItem(FORM_MSG_KEY);
    if (!raw) return { net: false, msg: '' };
    sessionStorage.removeItem(FORM_MSG_KEY);
    const parsed = JSON.parse(raw) as { net?: boolean; msg?: string };
    return { net: Boolean(parsed.net), msg: String(parsed.msg || '') };
  } catch {
    return { net: false, msg: '' };
  }
}

function SaveForm({ phase, pins, saved, onPhase }: { phase: SavePhase; pins: string[]; saved: string[]; onPhase: (p: SavePhase) => void }) {
  const existing = loadProfile();
  const [held] = useState(() => readFormMsg());
  const [email, setEmail] = useState(existing?.email || '');
  const [zip, setZip] = useState(existing?.zip || loadStepZip() || '');
  const [store, setStore] = useState(existing?.store || '');
  const [storeHint, setStoreHint] = useState('');
  const [touched, setTouched] = useState(phase === 'save-error');
  const [net, setNet] = useState(phase === 'save-network-error' || held.net);
  const [busy, setBusy] = useState(false);
  const [formMsg, setFormMsg] = useState(held.msg);
  const [zipTable, setZipTable] = useState<Record<string, [number, number]> | null>(null);

  useEffect(() => {
    let live = true;
    loadZips().then((table) => { if (live) setZipTable(table); });
    return () => { live = false; };
  }, []);

  useEffect(() => {
    const hit = nearestStoreForZip(zip, zipTable);
    if (hit.ok) {
      setStore(hit.store.code);
      const city = hit.store.label.split('·')[0].trim();
      setStoreHint(`We'll show inventory closest to ${city}.`);
    } else {
      setStore('');
      setStoreHint('');
    }
  }, [zip, zipTable]);

  const emailErr = !email.trim() ? 'Enter your email.' : !emailOk(email) && 'That email looks incomplete. Try name@example.com.';
  const zipErr = !zip.trim()
    ? 'Enter your ZIP code.'
    : !/^\d{5}$/.test(zip.trim())
      ? 'Enter a 5-digit ZIP code.'
      : (zipTable && !nearestStoreForZip(zip, zipTable).ok) ? "We couldn't find that ZIP. Try a nearby ZIP code." : '';
  const errs = { email: emailErr, zip: zipErr };
  const nErr = Object.values(errs).filter(Boolean).length;
  const valid = nErr === 0 && Boolean(store);
  const show = (k: keyof typeof errs) => (touched ? errs[k] || null : null);

  const submit = async () => {
    if (!valid) { setTouched(true); return; }
    setNet(false);
    setFormMsg('');
    setBusy(true);
    rememberStepZip(zip.trim());
    try {
      await submitCustomerProfile({
        firstName: existing?.firstName || '',
        lastName: existing?.lastName || '',
        email: email.trim(),
        phone: existing?.phone || '',
        store,
        zip: zip.trim(),
        consent: existing?.consent || false,
        answers: loadAnswers(),
        pins,
        saved,
      });
      closeToResults(onPhase);
    } catch (err) {
      const e = asSaveAuthError(err);
      setBusy(false);
      setNet(e.code === 'network');
      setFormMsg(e.message);
    }
  };

  return (
    <Dialog frame="frame-save-progress" overline="Save Progress" title="Save your matches" onClose={() => closeToResults(onPhase)} closeLabel="Close"
      bar={<>
        {!valid && <p id="unlock-reason" className="ss-reason" data-spec-id="info-unlock-reason">Add your ZIP code and email, or keep looking.</p>}
        <div className="ss-bar-btns">
          <Commit specId="btn-commit-save-contact" perm="profile.create" target="screen:results" disabled={!valid || busy} reason="unlock-reason" onClick={submit}>{busy ? 'Saving…' : 'Save my info'}</Commit>
          <Action specId="btn-action-skip-save" quiet onClick={() => closeToResults(onPhase)}>Keep looking</Action>
        </div>
      </>}>
      <p className="ss-body">Add a ZIP code and email if you want these matches held for your visit. You can keep looking without saving.</p>
      {formMsg && <Banner specId="info-save-contact-error" icon={net ? 'wifi-off' : 'circle-alert'} title="We couldn't save that just now.">{formMsg}</Banner>}
      {touched && nErr > 0 && <Banner specId="info-unlock-error-summary" title={`Fix ${nErr} ${nErr === 1 ? 'thing' : 'things'} to continue.`} />}
      <div className="ss-form-grid ss-form-grid-unlock">
        <Field id="sp-zip" label="ZIP code" value={zip} onChange={setZip} error={show('zip')} helper={storeHint || '5-digit U.S. ZIP.'} autoComplete="postal-code" inputMode="numeric" maxLength={5} required />
        <Field id="sp-email" label="Email" type="email" value={email} onChange={setEmail} error={show('email')} helper="So we can hold these matches for you." autoComplete="email" inputMode="email" required />
      </div>
    </Dialog>
  );
}

function SaveMerge({ onPhase }: { onPhase: (p: SavePhase) => void }) {
  const email = loadProfile()?.email || 'your email';
  return (
    <Dialog frame="frame-save-progress-merge" overline="Save Progress" title="We found your profile" onClose={() => closeToResults(onPhase)} closeLabel="Close Save Progress"
      bar={<div className="ss-bar-btns"><Commit specId="btn-commit-add-search" perm="profile.merge" target="frame-save-progress-success" onClick={() => go('save-success', onPhase)}>Add this search</Commit><Action specId="btn-action-not-me" quiet target="needs-rule:Q22" onClick={() => { void signOutShopper(); go('save', onPhase); }}>This isn't me</Action></div>}>
      <p className="ss-body">We'll add this search to it. Your Smart Shopper answers, top three, and saved RVs will join the ones already in <b data-example="true">{email}</b>'s portal.</p>
      <Tag kind="pdb" q="Q7" id="merge">existing email merges</Tag>
      <dl className="ss-kept" data-spec-id="list-merge-items">
        <div><dt>This search's answers</dt><dd>Added</dd></div>
        <div><dt>This search's top three</dt><dd>Merged</dd></div>
        <div><dt>This search's saved RVs</dt><dd>Added</dd></div>
      </dl>
      <Tag kind="rule" q="Q22" id="merge-rules">how top three / saved merge; "This isn't me" path</Tag>
    </Dialog>
  );
}

function SaveSuccess({ onPhase }: { onPhase: (p: SavePhase) => void }) {
  const profile = loadProfile();
  const name = profile && (profile.firstName || profile.lastName) ? `${profile.firstName} ${profile.lastName}`.trim() : 'your account';
  return (
    <Dialog frame="frame-save-progress-success" overline="Save Progress" title="Your progress is saved" onClose={() => closeToResults(onPhase)} closeLabel="Close"
      bar={<div className="ss-bar-btns"><Commit specId="btn-commit-go-to-portal" perm="portal.view" target="screen:portal" onClick={() => { goWelcome(); }}>Go to my portal</Commit><Action specId="btn-action-keep-shopping" quiet target="screen:results" onClick={() => closeToResults(onPhase)}>Keep shopping</Action></div>}>
      <div className="ss-ok"><VIcon name="circle-check" size={28} /></div>
      <p className="ss-body">Your Smart Shopper answers, top three, and saved RVs are in your customer portal. You're signed in as <b data-example="true">{name}</b>.</p>
      <Tag kind="pdb" q="Q23" id="after-success">after success → portal</Tag>
    </Dialog>
  );
}
