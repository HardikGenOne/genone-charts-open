import {expect, test} from 'bun:test';
import {workbook} from './xlsx';
test('an Excel file is a whole zip, and nothing in it can be read as a formula or break its XML', async () => {
  const file = await workbook([{name: 'A & B', columns: [{name: 'Text', width: 9, kind: 'text'}, {name: 'Number', width: 9, kind: 'number'}], rows: [['=1+1 <&>"\u0001', 1.5], ['रणनीति ₹', NaN], ['', Infinity]]}, {name: 'Words', plain: true, columns: [{name: '', width: 9, kind: 'text'}], rows: [['  indented']]}]);
  const path = `/tmp/genone-${crypto.randomUUID()}.xlsx`; await Bun.write(path, file);
  const out = async (...a: string[]) => { const p = Bun.spawn(['unzip', ...a], {stdout: 'pipe'}); return [await new Response(p.stdout).text(), await p.exited] as const; };
  expect((await out('-t', path))[1]).toBe(0);
  const [xml] = await out('-p', path, 'xl/worksheets/sheet1.xml');
  expect(xml).toContain('=1+1 &lt;&amp;&gt;&quot;</t>'); expect(xml).toContain('<v>1.5</v>'); expect(xml).toContain('∞'); expect(xml).toContain('रणनीति ₹'); expect(xml).not.toContain('<f>');
  expect(xml).toContain('<autoFilter ref="A1:B4"/>');
  await Bun.file(path).delete();
});
