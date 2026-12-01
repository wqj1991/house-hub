-- 玄关设计需求书：给设计师 / 工厂看的整份规格，一行存一份。
-- 跟收入文档一个路子：客户端每次保存直接整份覆盖，服务端是唯一真相。
create table if not exists foyer_design_doc (
  id integer primary key check (id = 1),
  doc text not null,
  updated_at text not null default (datetime('now'))
);
