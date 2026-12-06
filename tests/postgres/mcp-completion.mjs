// Run against a fresh disposable PostgreSQL database with MCP_TEST_DATABASE_URL.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import pg from "pg";

const connectionString = process.env.MCP_TEST_DATABASE_URL;
if (!connectionString) throw new Error("Set MCP_TEST_DATABASE_URL to an empty disposable database.");
const clients = [];
async function connect() {
  const client = new pg.Client({ connectionString });
  await client.connect();
  clients.push(client);
  return client;
}

const admin = await connect();
try {
  await admin.query(`create role authenticated; create role authenticator; create role anon;
    create role supabase_auth_admin; create schema auth; create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;`);
  for (const migration of ["20261004120000_profiles", "20261004130000_game_tables",
    "20261124010000_today_next_step", "20261126000000_compass_events", "20261206000000_mcp_reader",
    "20261207000000_mcp_writer_identity", "20261207010000_mcp_complete_step"]) {
    await admin.query(await readFile(new URL(`../../supabase/migrations/${migration}.sql`, import.meta.url), "utf8"));
  }

  const [owner, other, quest, step, replacement] = Array.from({ length: 5 }, () => randomUUID());
  await admin.query("insert into auth.users values ($1),($2)", [owner, other]);
  await admin.query("update profiles set prologue_completed_at = now(), dev_day_offset = 3 where user_id=$1", [owner]);
  await admin.query(`insert into quests(id,user_id,type,title,primary_attr) values
    ($1,$2,'main','Main','craft'),(gen_random_uuid(),$2,'system','Prologue','mind')`, [quest, owner]);
  const save = id => admin.query("insert into today_next_steps values ($1,$2,$3,'Saved title',current_date)", [owner,id,quest]);

  async function session(role, user) {
    const client = await connect();
    await client.query("set role " + role);
    await client.query("select set_config('request.jwt.claim.sub',$1,false)", [user]);
    return client;
  }
  async function complete(client, id, minutes = 30) {
    const result = await client.query("select mcp_complete_next_step($1,$2,$3) as id", [id,quest,minutes]);
    return result.rows[0].id;
  }
  const writer = await session("compass_mcp_writer", owner);
  const retry = await session("compass_mcp_writer", owner);
  const reader = await session("compass_mcp_reader", owner);
  const stranger = await session("compass_mcp_writer", other);
  assert.equal(await complete(writer, step), null);
  await save(step);
  await assert.rejects(complete(reader, step), { code: "42501" });
  await assert.rejects(writer.query("select write_today_next_step(null,null,null)"), { code: "42501" });
  await assert.rejects(writer.query("delete from today_next_steps"), { code: "42501" });
  assert.equal(await complete(stranger, step), null);
  await assert.rejects(complete(writer, step, 1441), { code: "22023" });
  assert.deepEqual(await Promise.all([complete(writer, step), complete(retry, step)]), [step, step]);

  await save(replacement);
  assert.equal(await complete(writer, step), step);
  assert.equal(await complete(writer, step, 31), null);
  const edited = randomUUID();
  await admin.query("update today_next_steps set id=$1 where user_id=$2", [edited, owner]);
  assert.equal(await complete(writer, replacement), null);
  assert.equal((await admin.query("select id from today_next_steps")).rows[0].id, edited);
  const checkpoints = await admin.query(`select title, minutes, id, occurred_at::date = current_date + 3 as shifted
    from checkpoints where source = 'manual'`);
  assert.deepEqual(checkpoints.rows, [{ title: "Saved title", minutes: 30, id: step, shifted: true }]);
  assert.deepEqual((await admin.query("select feature from unlocks order by feature")).rows,
    [{ feature: "habits" }, { feature: "side_quests" }]);
  assert.equal((await admin.query("select count(*)::int as n from checkpoints where source='system'")).rows[0].n, 2);
  // The first 30 minutes earn 5 points. Another 264 minutes add 44.
  // Six more minutes should cross the 50-point character unlock exactly once.
  await complete(writer, edited, 264);
  assert.equal((await admin.query("select 1 from unlocks where feature='character'")).rowCount, 0);
  const last = randomUUID();
  await save(last);
  await complete(writer, last, 6);
  assert.equal((await admin.query("select 1 from unlocks where feature='character'")).rowCount, 1);
  assert.equal((await admin.query("select 1 from checkpoints where title='Unlocked: Character'")).rowCount, 1);
  console.log("MCP completion database checks passed.");
} finally {
  await Promise.all(clients.map(client => client.end()));
}
