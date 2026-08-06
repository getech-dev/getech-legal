import pg from "pg";
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const expect = ["1969/12a","1978/59a","1983/8a","1983/17a","1983/39a","1984/57a","1985/87b","1986/112a","1987/23a","1988/39a"];
const { rows } = await pool.query(
  `select stable_id from authority_raw_objects
    where source_id='us-wi-executive-orders' and stable_id = any($1)`, [expect]);
const have = new Set(rows.map(r => r.stable_id));
console.log("expected lettered orders:", expect.length);
console.log("present in prod        :", have.size, [...have].join(",") || "(none)");
console.log("MISSING                :", expect.filter(x => !have.has(x)).join(", ") || "(none)");
const tot = await pool.query(
  `select count(*)::int c from authority_raw_objects where source_id='us-wi-executive-orders'`);
console.log("total us-wi-executive-orders objects:", tot.rows[0].c);
// also: any stable_id at all ending in a letter?
const anyLet = await pool.query(
  `select count(*)::int c from authority_raw_objects
    where source_id='us-wi-executive-orders' and stable_id ~ '[a-z]$'`);
console.log("objects whose stable_id ends in a letter:", anyLet.rows[0].c);
await pool.end();
