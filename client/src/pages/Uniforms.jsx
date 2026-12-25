import { useState } from 'react';
import { Download, PackagePlus, Plus, Shirt, Undo2 } from 'lucide-react';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useChild } from '../lib/child.jsx';
import { useFetch, usePageTab } from '../lib/hooks.js';
import { fdate, money } from '../lib/format.js';
import { Alert, Badge, Button, Card, Empty, ErrorBox, FormModal, Input, PageHead, SearchBox, Select, Stat, StatusBadge, Table, Tabs, useConfirm, useToast } from '../components/ui.jsx';
import { Receipt } from './Fees.jsx';

const STATE = { not_issued: ['warn', 'Not issued'], payment_pending: ['bad', 'Payment pending'], collected: ['ok', 'Issued and paid'] };
const COLLECT = [{ value: 'invoice', label: 'Add to the fee dues (pay later)' }, { value: 'paid_now', label: 'Paid now at the counter' }, { value: 'free', label: 'Free of charge' }];

function IssueForm({ student, items, onClose, onDone }) {
  const [q, setQ] = useState(''); const found = useFetch(!student && q.length > 1 ? `/students?limit=8&status=active&q=${encodeURIComponent(q)}` : null);
  const [sid, setSid] = useState(student?.student_id || ''); const [qty, setQty] = useState({}); const [collect, setCollect] = useState('invoice'); const [method, setMethod] = useState('cash'); const [note, setNote] = useState('');
  const lines = items.filter((i) => Number(qty[i.id]) > 0); const total = lines.reduce((a, i) => a + i.price * Number(qty[i.id]), 0);
  return (
    <FormModal title={`Issue uniform${student ? `: ${student.name}` : ''}`} size="wide" submitLabel={collect === 'paid_now' ? `Issue and take ${money(total)}` : 'Issue'} onClose={onClose}
      onSubmit={async () => { if (!sid) throw new Error('Choose a student'); if (!lines.length) throw new Error('Enter a quantity for at least one item');
        onDone(await api.post('/uniforms/issue', { student_id: Number(sid), items: lines.map((i) => ({ item_id: i.id, qty: Number(qty[i.id]) })), collect, method: collect === 'paid_now' ? method : undefined, note: note || undefined })); }}>
      {!student && <><Input label="Find student" placeholder="Name or admission number" value={q} onChange={setQ} />{found.data?.rows?.length > 0 && <div className="row">{found.data.rows.map((s) => <button type="button" key={s.id} className={`chip ${Number(sid) === s.id ? 'on' : ''}`} onClick={() => setSid(s.id)}>{s.name} <span className="muted">· {s.class_label || s.admission_no}</span></button>)}</div>}</>}
      <div className="table-wrap"><table className="table"><thead><tr><th>Item</th><th>Size</th><th className="right">Price</th><th className="right">In stock</th><th>Qty</th></tr></thead><tbody>
        {items.map((i) => <tr key={i.id}><td><b>{i.name}</b></td><td>{i.size}</td><td className="right">{money(i.price)}</td><td className="right">{i.stock}</td>
          <td><input className="input" style={{ width: 80 }} type="number" min="0" max={Math.min(50, i.stock)} disabled={!i.stock} aria-label={`Quantity of ${i.name} ${i.size}`} value={qty[i.id] ?? ''} onChange={(e) => setQty((x) => ({ ...x, [i.id]: e.target.value }))} /></td></tr>)}</tbody></table></div>
      <div className="form-grid"><Select label="Payment" value={collect} onChange={setCollect} options={COLLECT} />{collect === 'paid_now' && <Select label="Mode" value={method} onChange={setMethod} options={['cash', 'upi', 'card', 'netbanking', 'cheque'].map((m) => ({ value: m, label: m.toUpperCase() === 'UPI' ? 'UPI' : m[0].toUpperCase() + m.slice(1) }))} />}<Input label="Note" value={note} onChange={setNote} /></div>
      <div className="row between"><span className="muted">{lines.reduce((a, i) => a + Number(qty[i.id]), 0)} pieces</span><b style={{ fontSize: 18 }}>{collect === 'free' ? 'Free' : money(total)}</b></div>
    </FormModal>
  );
}

function ItemForm({ item, onClose, onSaved }) {
  const [f, setF] = useState({ name: item?.name || '', size: item?.size || 'Free', price: item?.price ?? '', stock: item?.stock ?? 0 }); const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  return <FormModal title={item ? 'Edit item' : 'New uniform item'} size="narrow" onClose={onClose} onSubmit={async () => { const b = { ...f, price: Number(f.price), stock: Number(f.stock) }; if (item) await api.put(`/uniforms/items/${item.id}`, b); else await api.post('/uniforms/items', b); onSaved(); }}>
    <Input label="Item *" value={f.name} onChange={set('name')} required placeholder="Shirt, Tie, PE T-shirt" /><div className="form-grid"><Input label="Size" value={f.size} onChange={set('size')} placeholder="S, M, 28, Free" /><Input label="Price *" type="number" min="0" step="0.01" value={f.price} onChange={set('price')} required />
      {!item && <Input label="Opening stock" type="number" min="0" value={f.stock} onChange={set('stock')} />}</div>
  </FormModal>;
}

function Staff() {
  const toast = useToast(); const [ask, node] = useConfirm(); const [tab, setTab] = usePageTab('uniforms', 'tracking'); const [q, setQ] = useState(''); const [cls, setCls] = useState(''); const [state, setState] = useState('');
  const classes = useFetch('/classes?mine=1'); const items = useFetch('/uniforms/items'); const track = useFetch(`/uniforms/tracking${cls ? `?class_id=${cls}` : ''}`); const issues = useFetch(tab === 'issued' ? '/uniforms/issues' : null, [tab]);
  const [issue, setIssue] = useState(null); const [item, setItem] = useState(null); const [stock, setStock] = useState(null); const [rc, setRc] = useState(null);
  const { user } = useAuth(); const manage = ['admin', 'finance'].includes(user.role);
  const rows = (track.data?.rows || []).filter((r) => (!state || r.state === state) && (!q || `${r.name} ${r.admission_no}`.toLowerCase().includes(q.toLowerCase()))); const t = track.data?.totals || {};
  const done = (r) => { setIssue(null); toast(r.receipt_no ? `Issued. Receipt ${r.receipt_no}` : r.total > 0 ? `Issued. ${money(r.total)} added to fee dues` : 'Issued'); if (r.receipt_id) setRc(r.receipt_id); track.reload(); items.reload(); issues.reload(); };
  const back = async (u) => { if (!(await ask({ title: 'Take this uniform back?', message: `${u.item_name} ${u.size} x${u.qty} for ${u.student_name}. It returns to stock and unpaid fees are reduced.`, confirm: 'Take back' }))) return; try { await api.post(`/uniforms/issues/${u.id}/return`, {}); toast('Returned to stock'); issues.reload(); items.reload(); track.reload(); } catch (e) { toast(e.message, 'bad'); } };
  return (
    <>
      <PageHead title="Uniforms" sub="Stock, distribution and who still has to collect or pay."><Button variant="primary" icon={Plus} onClick={() => setIssue({})}>Issue uniform</Button></PageHead>
      <div className="grid g3" style={{ marginBottom: 14 }}><Stat label="Not issued yet" value={t.not_issued ?? '-'} tone="warn" onClick={() => { setTab('tracking'); setState('not_issued'); }} /><Stat label="Issued, payment pending" value={t.payment_pending ?? '-'} tone="bad" onClick={() => { setTab('tracking'); setState('payment_pending'); }} /><Stat label="Issued and paid" value={t.collected ?? '-'} tone="ok" onClick={() => { setTab('tracking'); setState('collected'); }} /></div>
      <div style={{ marginBottom: 16 }}><Tabs value={tab} onChange={setTab} tabs={[{ id: 'tracking', label: 'Distribution tracking' }, { id: 'stock', label: 'Stock & prices' }, { id: 'issued', label: 'Issued log' }]} /></div>
      {tab === 'tracking' && <>
        <div className="row" style={{ marginBottom: 12 }}><SearchBox value={q} onChange={setQ} /><Select value={cls} onChange={setCls} placeholder="All classes" options={(classes.data?.rows || []).map((c) => ({ value: c.id, label: c.label }))} />
          <Select value={state} onChange={setState} placeholder="Any status" options={Object.entries(STATE).map(([value, [, label]]) => ({ value, label }))} /><span className="grow" />
          <Button icon={Download} onClick={() => api.download(`/uniforms/tracking?format=csv${cls ? `&class_id=${cls}` : ''}`, 'uniform-tracking.csv').catch((e) => toast(e.message, 'bad'))}>CSV</Button></div>
        <ErrorBox error={track.error} retry={track.reload} />
        <Card pad={false}><Table loading={track.loading} rows={rows} rowKey="student_id" empty="No students match" columns={[{ title: 'Student', render: (r) => <div><b>{r.name}</b><div className="muted small">{r.admission_no} · {r.class_label || '-'}</div></div> }, { title: 'Pieces', align: 'right', render: (r) => r.pieces },
          { title: 'Billed', align: 'right', render: (r) => money(r.billed) }, { title: 'Pending', align: 'right', render: (r) => (r.pending > 0 ? <span style={{ color: 'var(--bad)' }}>{money(r.pending)}</span> : '-') },
          { title: 'Status', render: (r) => <Badge tone={STATE[r.state][0]}>{STATE[r.state][1]}</Badge> }, { title: '', render: (r) => <Button size="sm" icon={Shirt} onClick={() => setIssue(r)}>{r.pieces ? 'Issue more' : 'Issue'}</Button> }]} /></Card></>}
      {tab === 'stock' && <>
        <div className="row" style={{ marginBottom: 12 }}><span className="grow muted small">Prices and quantity in hand. Issuing a uniform reduces stock automatically.</span>{manage && <Button variant="primary" icon={Plus} onClick={() => setItem({})}>New item</Button>}</div>
        <Card pad={false}><Table loading={items.loading} rows={items.data?.rows} empty="No items yet" columns={[{ title: 'Item', render: (i) => <b>{i.name}</b> }, { title: 'Size', render: (i) => i.size }, { title: 'Price', align: 'right', render: (i) => money(i.price) },
          { title: 'In stock', align: 'right', render: (i) => <Badge tone={i.stock === 0 ? 'bad' : i.stock < 10 ? 'warn' : 'ok'}>{i.stock}</Badge> }, { title: 'With students', align: 'right', render: (i) => i.issued },
          { title: '', render: (i) => manage && <div className="row end" style={{ flexWrap: 'nowrap' }}><Button size="sm" icon={PackagePlus} onClick={() => setStock(i)}>Stock</Button><Button size="sm" variant="ghost" onClick={() => setItem(i)}>Edit</Button></div> }]} /></Card></>}
      {tab === 'issued' && <><ErrorBox error={issues.error} retry={issues.reload} /><Card pad={false}><Table loading={issues.loading} rows={issues.data?.rows} empty="Nothing issued yet" columns={[{ title: 'Date', render: (u) => fdate(u.issued_on) }, { title: 'Student', render: (u) => <div><b>{u.student_name}</b><div className="muted small">{u.admission_no} · {u.class_label}</div></div> },
        { title: 'Item', render: (u) => `${u.item_name} ${u.size} × ${u.qty}` }, { title: 'Amount', align: 'right', render: (u) => money(u.amount) }, { title: 'Payment', render: (u) => <StatusBadge status={u.payment_status} /> },
        { title: '', render: (u) => u.status === 'issued' ? <Button size="sm" variant="ghost" icon={Undo2} onClick={() => back(u)}>Take back</Button> : <Badge tone="gray">returned</Badge> }]} /></Card></>}
      {issue && items.data && <IssueForm student={issue.student_id ? issue : null} items={items.data.rows} onClose={() => setIssue(null)} onDone={done} />}
      {item && <ItemForm item={item.id ? item : null} onClose={() => setItem(null)} onSaved={() => { setItem(null); items.reload(); toast('Saved'); }} />}
      {stock && <FormModal title={`Stock: ${stock.name} ${stock.size}`} size="narrow" submitLabel="Update stock" onClose={() => setStock(null)} onSubmit={async () => { const d = Number(stock.delta); if (!d) throw new Error('Enter how many were added (or a negative number to remove)'); await api.post(`/uniforms/items/${stock.id}/stock`, { delta: d }); setStock(null); items.reload(); toast('Stock updated'); }}>
        <p style={{ margin: 0 }}>In stock now: <b>{stock.stock}</b></p><Input label="Add (+) or remove (-)" type="number" step="1" value={stock.delta ?? ''} onChange={(v) => setStock((s) => ({ ...s, delta: v }))} autoFocus /></FormModal>}
      {rc && <Receipt id={rc} onClose={() => setRc(null)} />}{node}
    </>
  );
}

function Family() {
  const { child } = useChild(); const { data, loading, error, reload } = useFetch(child ? `/uniforms/issues?student_id=${child.id}` : null, [child?.id]);
  if (!child) return <Empty title="No child selected" />;
  return <><PageHead title="Uniforms" sub={child.name} /><ErrorBox error={error} retry={reload} />{data?.rows?.some((u) => u.payment_status === 'unpaid' || u.payment_status === 'partial') && <Alert tone="warn">Some uniform items are not paid for yet. Pay from Fees & Payments.</Alert>}
    <Card pad={false}><Table loading={loading} rows={data?.rows} empty="No uniform issued yet" columns={[{ title: 'Date', render: (u) => fdate(u.issued_on) }, { title: 'Item', render: (u) => `${u.item_name} ${u.size} × ${u.qty}` }, { title: 'Amount', align: 'right', render: (u) => money(u.amount) }, { title: 'Payment', render: (u) => <StatusBadge status={u.payment_status} /> }]} /></Card></>;
}

export default function Uniforms() { const { user } = useAuth(); return ['parent', 'student'].includes(user.role) ? <Family /> : <Staff />; }
