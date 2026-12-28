import { useMemo, useState } from 'react';
import * as api from '../api';
import { useAuth, useData, useNow, useToast } from '../context/AppContext';
import { Avatar, Empty, Field, Modal, PageHeader, Pill, Segmented } from '../components/ui';
import { Link } from 'react-router-dom';
import Icon from '../components/Icon';
import { AGENCY, BLOOD_GROUPS, EXEC_STATUS, EXEC_TYPES, LOGIN_ID_RE, PINCODE_RE, USER_STATUS } from '../config/verification';
import { isBirthday } from '../utils/birthday';
import { caseTat } from '../utils/tat';
import { isShareOpen } from '../utils/share';
import { copyText, fmtDate, todayISO } from '../utils/format';

const COPY = {
  OL: { title: 'Operational leads', subtitle: 'Back-end team using the web panel — can create cases and set final status', single: 'operational lead', designation: 'Operations', empty: { employeeId: '', name: '', mobile: '', email: '', doj: '', dob: '', pincode: '', bloodGroup: '', salary: '', relievedOn: '', status: 'Active', photo: '' } },
  THIRD_PERSON: { title: 'Third persons', subtitle: 'Registered people a field officer can share a case with. They see only the cases shared with them.', single: 'third person', designation: 'Third person', empty: { name: '', email: '', mobile: '', status: 'Active' } },
  EXECUTIVE: { title: 'Field executives', subtitle: 'Field officers using the mobile app', single: 'field executive', designation: 'Field Executive', empty: { employeeId: '', name: '', mobile: '', email: '', altMobile: '', address: '', location: '', doj: '', dob: '', pincode: '', bloodGroup: '', execType: 'FIELD_OFFICER', companyName: 'Reliable Services', reportingManagerId: '', status: 'Active', photo: '' } },
};

const STATUS_TONE = { Active: 'green', Inactive: 'slate', Suspended: 'red', Deleted: 'red' };

const loginText = ({ name, email, password }, appUser) =>
  `Hello ${name}, your Reliable Services login:\n${appUser ? 'Email' : 'Login ID'}: ${email}\nPassword: ${password}\n${appUser ? 'Sign in on the Reliable Services mobile app.' : `Sign in at ${window.location.origin}/login and change the password.`}`;

// Shrinks the uploaded photo so it stays light (backend will store the original).
function readPhoto(file) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const s = 192;
      const canvas = document.createElement('canvas');
      canvas.width = s;
      canvas.height = s;
      const min = Math.min(img.width, img.height);
      canvas.getContext('2d').drawImage(img, (img.width - min) / 2, (img.height - min) / 2, min, min, 0, 0, s, s);
      resolve(canvas.toDataURL('image/jpeg', 0.82));
    };
    img.src = URL.createObjectURL(file);
  });
}

export default function Team({ role }) {
  const { isAdmin } = useAuth();
  const data = useData();
  const toast = useToast();
  const now = useNow(60000);
  const cfg = COPY[role];
  const people = { OL: data.ols, EXECUTIVE: data.executives, THIRD_PERSON: data.thirdPersons }[role];
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(cfg.empty);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [creds, setCreds] = useState(null); // { name, email, password } shown once after create / reset

  const load = useMemo(() => {
    const m = {};
    data.cases.forEach((c) => {
      const late = caseTat(c, now).state === 'OUT_OF_TAT';
      c.legs.forEach((l) => {
        if (l.status === 'SUBMITTED') return;
        const who = role === 'THIRD_PERSON' ? isShareOpen(l) && l.share.to.id : l.executiveId;
        if (!who) return;
        m[who] = m[who] || { open: 0, late: 0 };
        m[who].open++;
        if (late) m[who].late++;
      });
    });
    return m;
  }, [data.cases, now, role]);

  const isThird = role === 'THIRD_PERSON';
  const appUser = role !== 'OL'; // signs in to the mobile app; only Active / Deleted
  const statusOptions = appUser ? EXEC_STATUS : USER_STATUS;
  // field team: deleted ones are hidden unless "Deleted" is chosen in the filter
  const list = people.filter(
    (p) => (status ? p.status === status : !(appUser && p.status === 'Deleted')) && `${p.name} ${p.employeeId} ${p.mobile} ${p.location || ''}`.toLowerCase().includes(q.toLowerCase()),
  );

  const open = (p) => {
    setEditing(p || {});
    setForm(p ? { ...cfg.empty, ...p } : isThird ? cfg.empty : { ...cfg.empty, employeeId: '', doj: todayISO() });
    setErrors({});
    if (!p && !isThird) api.users.nextEmployeeId(role).then((employeeId) => setForm((f) => (f.employeeId ? f : { ...f, employeeId }))).catch(() => {});
  };

  async function resetPassword() {
    const typed = window.prompt(
      `New password for ${editing.name}.\n\nType a password (at least 8 characters), or leave it empty to generate one. Their current password will stop working.`,
      '',
    );
    if (typed === null) return; // cancelled
    if (typed.trim() && typed.trim().length < 8) {
      toast('Password must be at least 8 characters', 'error');
      return;
    }
    try {
      const password = await api.users.resetPassword(editing.id, typed.trim());
      setEditing(null);
      setCreds({ name: editing.name, email: editing.email, mobile: editing.mobile, password });
    } catch (x) {
      toast(x.message, 'error');
    }
  }
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  function validate() {
    const e = {};
    if (!isThird && !form.employeeId.trim()) e.employeeId = 'Required';
    if (!form.name.trim()) e.name = 'Required';
    if (!/^\d{10}$/.test(form.mobile)) e.mobile = '10-digit mobile number';
    if (role === 'OL') {
      const id = form.email.trim();
      if (id ? id.length < 3 || !LOGIN_ID_RE.test(id) : editing.id) e.email = 'Letters, numbers and . _ - only, e.g. ops1@reliable';
    } else if (!/^\S+@\S+\.\S+$/.test(form.email)) e.email = 'Valid email ID';
    if (isThird) {
      setErrors(e);
      return !Object.keys(e).length;
    }
    if (!form.doj) e.doj = 'Required';
    if (!form.dob) e.dob = 'Required';
    else if (form.dob >= todayISO()) e.dob = 'Must be in the past';
    if (!PINCODE_RE.test(form.pincode)) e.pincode = '6-digit PIN code';
    if (role === 'EXECUTIVE') {
      if (form.altMobile && !/^\d{10}$/.test(form.altMobile)) e.altMobile = '10-digit number';
      if (!form.address.trim()) e.address = 'Required';
      if (!form.location.trim()) e.location = 'Required';
    }
    setErrors(e);
    return !Object.keys(e).length;
  }

  async function save(ev) {
    ev.preventDefault();
    if (!validate()) return;
    // the field team has only Active / Delete — older Inactive / Suspended become Active when saved
    const payload = appUser && form.status !== 'Deleted' && form.status !== 'Active' ? { ...form, status: 'Active' } : form;
    if (appUser && editing.id && form.status === 'Deleted' && editing.status !== 'Deleted') {
      const open = load[editing.id]?.open || 0;
      const msg = `Delete ${editing.name}? They will not be able to log in to the app.${open ? `\n\n${open} open visit(s) ${isThird ? 'shared with them go back to the field officer.' : 'are still assigned to them — transfer them to another executive.'}` : ''}`;
      if (!window.confirm(msg)) return;
    }
    setSaving(true);
    try {
      if (editing.id) {
        await api.users.update(editing.id, payload);
        toast(form.status === 'Deleted' && editing.status !== 'Deleted' ? `${editing.name} deleted` : 'Details updated');
      } else {
        const { user, tempPassword } = await api.users.create({ ...payload, role });
        setCreds({ name: user.name, email: user.email, mobile: user.mobile, password: tempPassword });
      }
      await data.refresh();
      setEditing(null);
    } catch (x) {
      toast(x.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="page">
      <PageHeader
        title={cfg.title}
        subtitle={cfg.subtitle}
        actions={
          isAdmin && (
            <button className="btn btn-primary" onClick={() => open(null)}>
              <Icon name="plus" /> Add {cfg.single}
            </button>
          )
        }
      />

      <div className="filters card">
        <div className="input-icon search">
          <Icon name="search" size={16} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, ID, mobile" />
        </div>
        <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
          <option value="">{appUser ? 'All (not deleted)' : 'All statuses'}</option>
          {statusOptions.map((s) => <option key={s}>{s}</option>)}
        </select>
      </div>

      <div className="card table-card">
        {list.length === 0 ? (
          <Empty icon="users" title={`No ${cfg.title.toLowerCase()} found`} />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Employee ID</th>
                  <th>Mobile</th>
                  <th>Email ID</th>
                  {role === 'EXECUTIVE' && <th>Location</th>}
                  {!isThird && <th>Joined</th>}
                  {appUser && <th className="num">Open / late</th>}
                  <th>Status</th>
                  {isAdmin && <th />}
                </tr>
              </thead>
              <tbody>
                {list.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <div className="person-cell">
                        <Avatar name={p.name} photo={p.photo} size={34} />
                        <div>
                          <strong>
                            {p.name}
                            {isBirthday(p.dob) && (
                              <span className="bday-tag" title="Birthday today">
                                <Icon name="cake" size={13} /> Birthday
                              </span>
                            )}
                          </strong>
                          <div className="muted small">{p.designation}{p.pincode ? ` · PIN ${p.pincode}` : ''}</div>
                        </div>
                      </div>
                    </td>
                    <td className="mono">{p.employeeId}</td>
                    <td className="mono">
                      {p.mobile}
                      {p.altMobile && <div className="muted small">{p.altMobile}</div>}
                    </td>
                    <td className="small">{p.email}</td>
                    {role === 'EXECUTIVE' && <td>{p.location}</td>}
                    {!isThird && <td className="small">{fmtDate(p.doj)}</td>}
                    {appUser && (
                      <td className="num">
                        {load[p.id]?.open || 0}
                        {load[p.id]?.late ? <span className="txt-red strong"> / {load[p.id].late}</span> : <span className="muted"> / 0</span>}
                      </td>
                    )}
                    <td><Pill tone={STATUS_TONE[p.status]}>{p.status}</Pill></td>
                    {isAdmin && (
                      <td className="num nowrap">
                        {!isThird && <Link
                          className="btn btn-ghost btn-xs"
                          to={`/team/${role === 'OL' ? 'leads' : 'executives'}/${p.id}/experience-letter`}
                          title="Experience letter"
                        >
                          <Icon name="report" size={13} /> Letter
                        </Link>}
                        <button className="btn btn-ghost btn-xs" onClick={() => open(p)}>
                          <Icon name="edit" size={13} /> Edit
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Modal
        open={!!editing}
        onClose={() => setEditing(null)}
        width={640}
        title={editing?.id ? `Edit ${cfg.single}` : `Add ${cfg.single}`}
        footer={
          <>
            {editing?.id && (
              <button className="btn btn-ghost" style={{ marginRight: 'auto' }} onClick={resetPassword}>
                Reset password
              </button>
            )}
            <button className="btn btn-ghost" onClick={() => setEditing(null)}>Cancel</button>
            <button className="btn btn-primary" form="person-form" disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
          </>
        }
      >
        <form id="person-form" className="form-grid" onSubmit={save} noValidate>
          {!isThird && <div className="photo-pick span-2">
            <Avatar name={form.name || '?'} photo={form.photo} size={64} />
            <label className="btn btn-ghost btn-sm">
              <Icon name="upload" size={14} /> {form.photo ? 'Change photograph' : 'Upload photograph'}
              <input
                type="file"
                accept="image/*"
                hidden
                onChange={async (e) => {
                  const file = e.target.files[0];
                  if (!file) return;
                  const photo = await readPhoto(file);
                  setForm((f) => ({ ...f, photo }));
                }}
              />
            </label>
            {form.photo && (
              <button type="button" className="link-btn small" onClick={() => setForm((f) => ({ ...f, photo: '' }))}>Remove</button>
            )}
          </div>}
          {!isThird && <Field label="Employee / user ID" required error={errors.employeeId}>
            <input value={form.employeeId} onChange={set('employeeId')} disabled={!!editing?.id} />
          </Field>}
          <Field label="Full name" required error={errors.name}>
            <input value={form.name} onChange={set('name')} />
          </Field>
          <Field label="Mobile number" required error={errors.mobile}>
            <input inputMode="numeric" maxLength={10} value={form.mobile} onChange={set('mobile')} />
          </Field>
          <Field
            label={role === 'OL' ? 'Email or login ID' : 'Email ID'}
            required={role !== 'OL' || !!editing?.id}
            error={errors.email}
            hint={role === 'OL' ? `Real email or company-style ID, e.g. ops1@reliable.${editing?.id ? '' : ' Leave blank to generate one.'}` : 'Used to sign in to the mobile app'}
          >
            <input type={role === 'OL' ? 'text' : 'email'} value={form.email} onChange={set('email')} />
          </Field>
          {role === 'EXECUTIVE' && (
            <>
              <Field label="Alternative contact number" error={errors.altMobile}>
                <input inputMode="numeric" maxLength={10} value={form.altMobile} onChange={set('altMobile')} />
              </Field>
              <Field label="Location (base city)" required error={errors.location}>
                <input value={form.location} onChange={set('location')} placeholder="e.g. Hubballi" />
              </Field>
              <Field label="Complete address" required className="span-2" error={errors.address}>
                <textarea rows={2} value={form.address} onChange={set('address')} />
              </Field>
              <Field label="Company name" hint="Printed on the field officer review">
                <input value={form.companyName} onChange={set('companyName')} placeholder="Reliable Services" />
              </Field>
              <Field label="Reporting manager" hint="Fixed for all field executives">
                <input value={`${AGENCY.reviewer} (${AGENCY.reviewerTitle})`} disabled />
              </Field>
              <Field label="Works as" required className="span-2">
                <Segmented value={form.execType || 'FIELD_OFFICER'} onChange={(v) => setForm((f) => ({ ...f, execType: v }))} options={EXEC_TYPES.map((t) => ({ value: t.key, label: t.label }))} />
              </Field>
            </>
          )}
          {!isThird && <>
          <Field label="Designation">
            <input value={role === 'EXECUTIVE' ? (form.execType === 'SAMPLER' ? 'Sampler' : 'Field Executive') : cfg.designation} disabled />
          </Field>
          <Field label="Blood group" hint="Printed on the ID card">
            <select value={form.bloodGroup || ''} onChange={set('bloodGroup')}>
              <option value="">Not given</option>
              {BLOOD_GROUPS.map((b) => <option key={b}>{b}</option>)}
            </select>
          </Field>
          {role === 'OL' && (
            <>
              <Field label="Salary offered (₹ / month)" hint="Visible to the admin only" error={errors.salary}>
                <input inputMode="numeric" value={form.salary ?? ''} onChange={(e) => setForm((f) => ({ ...f, salary: e.target.value.replace(/\D/g, '') }))} placeholder="e.g. 30000" />
              </Field>
              <Field label="Relieving date" hint="Only when the person leaves — used on the experience letter">
                <input type="date" value={form.relievedOn || ''} onChange={set('relievedOn')} />
              </Field>
            </>
          )}
          <Field label="Date of joining" required error={errors.doj}>
            <input type="date" value={form.doj} onChange={set('doj')} />
          </Field>
          <Field label="Date of birth" required error={errors.dob} hint="Used for birthday wishes">
            <input type="date" value={form.dob} max={todayISO()} onChange={set('dob')} />
          </Field>
          <Field
            label={role === 'EXECUTIVE' ? 'Base PIN code' : 'PIN code'}
            required
            error={errors.pincode}
            hint={role === 'EXECUTIVE' ? 'Used to suggest the nearest executive for new cases' : undefined}
          >
            <input inputMode="numeric" maxLength={6} value={form.pincode} onChange={set('pincode')} placeholder="580021" />
          </Field>
          </>}
          {isThird && !editing?.id ? null : appUser ? (
            <Field label="Status" hint={form.status === 'Deleted' ? 'Deleted people cannot log in and are hidden from the list.' : undefined}>
              <Segmented
                value={form.status === 'Deleted' ? 'Deleted' : 'Active'}
                onChange={(v) => setForm((f) => ({ ...f, status: v }))}
                options={[
                  { value: 'Active', label: 'Active' },
                  { value: 'Deleted', label: 'Delete' },
                ]}
              />
            </Field>
          ) : (
            <Field label="Status">
              <select value={form.status} onChange={set('status')}>
                {USER_STATUS.filter((s) => s !== 'Deleted').map((s) => <option key={s}>{s}</option>)}
              </select>
            </Field>
          )}
        </form>
      </Modal>

      <Modal
        open={!!creds}
        onClose={() => setCreds(null)}
        title="Login details"
        footer={<button className="btn btn-primary" onClick={() => setCreds(null)}>Done</button>}
      >
        {creds && (
          <div className="created">
            <p>
              Share these with <strong>{creds.name}</strong>. The password is shown only once.{' '}
              {appUser
                ? 'They cannot change it themselves — only the admin can set a new one (Edit → Reset password).'
                : 'They should change it after signing in.'}
            </p>
            <div className="feedback-box">
              <span className="field-label">{role === 'OL' ? 'Login ID' : 'Email ID'}</span>
              <div className="copy-row"><input readOnly value={creds.email} onFocus={(e) => e.target.select()} /></div>
              <span className="field-label">{appUser ? 'Password' : 'Temporary password'}</span>
              <div className="copy-row">
                <input readOnly value={creds.password} onFocus={(e) => e.target.select()} />
                <button className="btn btn-dark btn-sm" onClick={async () => toast((await copyText(loginText(creds, appUser))) ? 'Copied' : 'Could not copy')}>
                  <Icon name="copy" size={15} /> Copy
                </button>
                <a className="btn btn-ghost btn-sm" target="_blank" rel="noreferrer" href={`https://wa.me/91${creds.mobile}?text=${encodeURIComponent(loginText(creds, appUser))}`}>
                  <Icon name="whatsapp" size={15} /> WhatsApp
                </a>
              </div>
              <span className="field-hint">{appUser ? 'They sign in on the mobile app only.' : 'Sign in at the admin panel login page.'}</span>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
