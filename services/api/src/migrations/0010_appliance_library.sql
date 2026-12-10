-- 家电参数库（数据库）：查过的型号参数都留一份，跟「我选的家电」分开存。
-- 同一份 JSON 单行 doc，客户端整份覆盖；库只描述「这台机器长什么样」，
-- 到手价、备注、要不要买都归 appliance_picks_doc。
create table if not exists appliance_library_doc (
  id integer primary key check (id = 1),
  doc text not null,
  updated_at text not null default (datetime('now'))
);
