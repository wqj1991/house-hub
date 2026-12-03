-- 家电选购 · 待选清单：按品类存的候选机型 + AI 补出来的参数表。
-- 跟玄关需求书一个路子：整份 JSON 单行存，客户端每次保存整份覆盖，服务端是唯一真相。
create table if not exists appliance_picks_doc (
  id integer primary key check (id = 1),
  doc text not null,
  updated_at text not null default (datetime('now'))
);
