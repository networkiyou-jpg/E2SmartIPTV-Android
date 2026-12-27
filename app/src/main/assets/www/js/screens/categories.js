import { Screen, nav, VList, toast } from '../ui.js';
import { esc } from '../util.js';
import { _ } from '../i18n.js';
import { app } from '../app.js';
import { db } from '../db.js';
import { hidden } from '../store.js';
import { header, wireBack } from './common.js';

/** Show / hide categories (OK toggles; GREEN shows all; RED hides all; saved on exit). */
export class CategoriesScreen extends Screen {
  constructor(kind, done) { super(); this.kind = kind; this.done = done; }
  mount() {
    this.setFooter([['RED', 'Hide all'], ['GREEN', 'Show all'], ['BACK', 'Save']]);
    this.el.innerHTML = header(_('Show / hide categories')) + '<div class="vl" style="flex:1"></div>'; wireBack(this, nav);
    this.hid = new Set(hidden.get(app.sub.id, this.kind));
    this.list = new VList({ host: this.el.querySelector('.vl'), rowH: 54, render: (c) => `<span class="chk" style="width:1.4em">${this.hid.has(c.cat_id) ? '☐' : '☑'}</span><span class="nm">${esc(c.name)}</span>`, onActivate: (c) => this.toggle(c) });
    this.list.setActive(true);
    db.cats(app.sub.id, this.kind).then((c) => this.list.setItems(c));
  }
  toggle(c) { if (this.hid.has(c.cat_id)) this.hid.delete(c.cat_id); else this.hid.add(c.cat_id); this.list.refresh(); }
  hide() {}
  destroy() { this.list.destroy(); hidden.set(app.sub.id, this.kind, Array.from(this.hid)); if (this.done) this.done(); }
  key(k) {
    if (k === 'RED') { this.list.items.forEach((c) => this.hid.add(c.cat_id)); this.list.refresh(); return true; }
    if (k === 'GREEN') { this.hid.clear(); this.list.refresh(); return true; }
    if (k === 'BACK') { nav.pop(); return true; }
    return this.list.key(k) || true;
  }
}
