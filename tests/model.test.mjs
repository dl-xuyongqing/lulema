import test from "node:test";
import assert from "node:assert/strict";
import {dateKey,parseDate,shiftDate,emptyState,setRecord,editRecord,deleteRecord,recordsForDay,chartStatistics,setRecovery,statistics,calendarDays,recoveryProgress,mergeStates,validateState,importBackup,createSyncKey,SYNC_KEY_PATTERN,normalizeApiUrl} from "../src/model.js";
const reset=(s,date)=>setRecord(s,date,"reset",`${date}T08:00:00Z`);
test("日期跨年、闰年和无效日期",()=>{
  assert.equal(shiftDate("2024-02-28",1),"2024-02-29");assert.equal(shiftDate("2024-12-31",1),"2025-01-01");
  assert.equal(dateKey(parseDate("2026-11-18")),"2026-11-18");assert.throws(()=>parseDate("2026-02-29"));assert.throws(()=>parseDate("2026-13-01"));
  const feb=calendarDays(2024,1);assert.equal(feb.days.length,29);assert.equal(feb.offset,3);
});
test("从首次撸了到今天统计，空白日期自动计作没撸",()=>{
  let s=emptyState();for(const d of ["2026-11-10","2026-11-13","2026-11-13","2026-11-15"])s=reset(s,d);
  const stats=statistics(s,"2026-11-18","2026-11",Date.parse("2026-11-18T08:00:00Z"));
  assert.equal(stats.firstDate,"2026-11-10");assert.equal(stats.totalDays,9);assert.equal(stats.eventDays,3);assert.equal(stats.total,4);
  assert.equal(stats.current,3);assert.equal(stats.ratio,67);
  assert.equal(statistics(s,"2026-11-12","2026-11",Date.parse("2026-11-12T08:00:00Z")).current,2);assert.equal(statistics(s,"2026-11-12").totalDays,3);
  s=deleteRecord(s,recordsForDay(s,"2026-11-15")[0].id);assert.equal(statistics(s,"2026-11-18","2026-11",Date.parse("2026-11-18T08:00:00Z")).current,5);
});
test("当前连续没撸按最近一次记录后的完整 24 小时计算",()=>{
  let s=setRecord(emptyState(),"2026-11-01","reset","2026-11-01T08:00:00Z",1);
  assert.equal(statistics(s,"2026-11-02","2026-11",Date.parse("2026-11-02T07:59:59Z")).current,0);
  assert.equal(statistics(s,"2026-11-02","2026-11",Date.parse("2026-11-02T08:00:00Z")).current,1);
  assert.equal(statistics(s,"2026-11-03","2026-11",Date.parse("2026-11-03T07:59:59Z")).current,1);
  assert.equal(statistics(s,"2026-11-03","2026-11",Date.parse("2026-11-03T08:00:00Z")).current,2);
  s=setRecord(s,"2026-11-03","reset","2026-11-03T09:00:00Z",2);
  assert.equal(statistics(s,"2026-11-04","2026-11",Date.parse("2026-11-04T08:59:59Z")).current,0);
  assert.equal(statistics(s,"2026-11-04","2026-11",Date.parse("2026-11-04T09:00:00Z")).current,1);
});
test("同比和环比按相同日期区间比较撸了次数",()=>{
  let s=emptyState();for(const date of ["2025-11-03","2025-12-02","2025-12-20","2026-10-01","2026-10-02","2026-11-01","2026-11-02","2026-11-03","2026-11-20","2026-12-01","2026-12-02"])s=reset(s,date);
  const stats=statistics(s,"2026-12-16","2026-12",Date.parse("2026-12-16T08:00:00Z"));
  assert.equal(stats.comparisonCurrentCount,2);assert.equal(stats.previousMonthResetCount,3);assert.equal(stats.yearAgoResetCount,1);
  assert.equal(stats.monthOverMonth,-33);assert.equal(stats.yearOverYear,100);
  assert.equal(statistics(emptyState(),"2026-12-16").monthOverMonth,null);assert.equal(statistics(emptyState(),"2026-12-16").yearOverYear,null);
});
test("月度分母按统计起点和今天截取，删除后重算",()=>{
  let s=reset(emptyState(),"2026-10-31");s=reset(s,"2026-11-02");
  const stats=statistics(s,"2026-11-18");assert.equal(stats.monthTotal,18);assert.equal(stats.monthClear,17);assert.equal(stats.ratio,94);assert.equal(stats.totalDays,19);
  assert.equal(statistics(s,"2026-11-18","2026-09").ratio,null);
  s=deleteRecord(s,recordsForDay(s,"2026-11-02")[0].id);assert.equal(statistics(s,"2026-11-18").ratio,100);assert.equal(statistics(s,"2026-11-18").total,1);
  assert.equal(statistics(reset(emptyState(),"2026-11-10"),"2026-11-18").monthTotal,9);
});
test("离线修改合并收敛，删除标记不会被旧设备复活",()=>{
  const base=setRecord(emptyState(),"2026-11-01","reset","2026-11-01T08:00:00Z",1),id=Object.keys(base.records)[0],removed=deleteRecord(base,id,2);
  assert.equal(mergeStates(base,removed).records[id].status,null);assert.deepEqual(mergeStates(base,removed),mergeStates(removed,base));
  const one={...base.records[id],updatedAt:8,mutationId:"aaaaaaaa"},two={...one,status:null,mutationId:"bbbbbbbb"};
  const a={version:2,records:{[one.id]:one},recovery:null},b={version:2,records:{[two.id]:two},recovery:null};
  assert.deepEqual(mergeStates(a,b),mergeStates(b,a));assert.deepEqual(mergeStates(a,a),a);
});
test("时间进度使用最近事件，支持手动起点和 120 小时封顶",()=>{
  let s=setRecord(emptyState(),"2026-11-01","reset","2026-11-01T00:00:00Z");s=setRecord(s,"2026-11-02","reset","2026-11-02T00:00:00Z");
  assert.equal(recoveryProgress(s,Date.parse("2026-11-03T00:00:00Z")).hours,24);assert.equal(recoveryProgress(s,Date.parse("2026-11-08T00:00:00Z")).progress,1);
  s=setRecovery(s,"2026-11-01T00:00:00Z");assert.equal(recoveryProgress(s,Date.parse("2026-11-03T00:00:00Z")).hours,48);
  s=setRecovery(s,null);assert.equal(recoveryProgress(s,Date.parse("2026-11-03T00:00:00Z")).hours,24);
});
test("备份只接受正确格式，原数据不因导入失败而改变",()=>{
  const s=reset(emptyState(),"2026-11-01");assert.throws(()=>validateState({version:1,records:{"2026-11-01":{status:"clear"}}}));
  const id=Object.keys(s.records)[0],future={...s,records:{[id]:{...s.records[id],date:"2099-01-01",occurredAt:"2099-01-01T08:00:00Z"}}};
  assert.throws(()=>importBackup(s,future,"2026-11-18"),/未来日期/);assert.equal(Object.keys(s.records).length,1);
  const imported=importBackup(s,deleteRecord(s,id));assert.equal(imported.records[id].status,null);
  assert.equal(imported.records[id].date,"2026-11-01");
});
test("同一天可反复添加，按天计算状态、按条计算次数，单条修改删除",()=>{
  let s=emptyState();
  for(let i=0;i<12;i++)s=setRecord(s,"2026-11-01","reset",`2026-11-01T${String(i).padStart(2,"0")}:00:00Z`);
  assert.equal(recordsForDay(s,"2026-11-01").length,12);
  const stats=statistics(s,"2026-11-01","2026-11",Date.parse("2026-11-01T12:00:00Z"));assert.equal(stats.total,12);assert.equal(stats.totalDays,1);assert.equal(stats.resetCount,12);assert.equal(stats.current,0);assert.equal(stats.ratio,0);
  const id=recordsForDay(s,"2026-11-01").find(r=>r.status==="reset").id;
  s=editRecord(s,id,"2026-11-01","reset","2026-11-01T13:00:00Z");assert.equal(statistics(s,"2026-11-01").resetCount,12);assert.equal(s.records[id].occurredAt,"2026-11-01T13:00:00Z");
  s=deleteRecord(s,id);assert.equal(statistics(s,"2026-11-01").total,11);assert.equal(recordsForDay(s,"2026-11-01").length,11);
});
test("同一天不同设备的新增不会相互覆盖",()=>{
  const a=setRecord(emptyState(),"2026-11-01","reset","2026-11-01T10:00:00Z",1),b=setRecord(emptyState(),"2026-11-01","reset","2026-11-01T11:00:00Z",1);
  const merged=mergeStates(a,b);assert.equal(recordsForDay(merged,"2026-11-01").length,2);assert.deepEqual(merged,mergeStates(b,a));
  const id=Object.keys(a.records)[0],removed=deleteRecord(merged,id,3);assert.equal(recordsForDay(mergeStates(removed,a),"2026-11-01").length,1);
});
test("旧备份稳定迁移，重复导入不增加条数，旧删除标记仍有效",()=>{
  const legacy={version:1,records:{"2026-11-01":{date:"2026-11-01",status:"clear",occurredAt:null,updatedAt:1,mutationId:"legacy_01"}},recovery:null};
  const migrated=validateState(legacy);assert.equal(migrated.version,2);assert.equal(migrated.records["day_2026-11-01"].status,"clear");
  let s=importBackup(emptyState(),legacy,"2026-11-18");s=importBackup(s,legacy,"2026-11-18");assert.equal(Object.keys(s.records).length,1);
  assert.equal(recordsForDay(s,"2026-11-01").length,0);assert.equal(statistics(s,"2026-11-18").firstDate,null);
  assert.equal(statistics(reset(s,"2026-11-10"),"2026-11-18").firstDate,"2026-11-10");
  s=deleteRecord(s,"day_2026-11-01");assert.equal(mergeStates(s,migrated).records["day_2026-11-01"].status,null);
  assert.throws(()=>validateState({...s,records:{wrong_id:migrated.records["day_2026-11-01"]}}),/标识/);
});
test("逐年下钻到十二个月，跨年记录分别累计，未来月份不计零次",()=>{
  let s=emptyState();
  const at=new Date(2026,0,3,13).toISOString();
  for(let i=0;i<3;i++)s=setRecord(s,"2026-01-03","reset",at);
  s=setRecord(s,"2025-12-31","reset",new Date(2025,11,31,3).toISOString());
  const annual=chartStatistics(s,"2026-01-04",{dimension:"yearly"});assert.deepEqual(annual.points.map(p=>p.count),[1,3]);assert.equal(annual.total,4);assert.equal(annual.trackedDays,5);
  for(const point of annual.points){const monthly=chartStatistics(s,"2026-01-04",point.drilldown);assert.equal(monthly.points.length,12);assert.equal(monthly.total,point.count);assert.equal(monthly.trackedDays,point.trackedDays);}
  const c=chartStatistics(s,"2026-01-04",{dimension:"monthly",year:2026});assert.equal(c.total,3);assert.equal(c.points[0].trackedDays,4);assert.equal(c.points[1].future,true);
  const daily=chartStatistics(s,"2026-01-04",{dimension:"daily",year:2026,month:1,week:1});assert.equal(daily.points.find(p=>p.start==="2026-01-02").count,0);assert.equal(daily.points[0].tracked,true);assert.equal(daily.points[4].future,true);
});
test("无首次记录时不统计，删除首次记录会移动起点，删除全部恢复空状态",()=>{
  assert.equal(statistics(emptyState(),"2026-11-18").ratio,null);assert.equal(chartStatistics(emptyState(),"2026-11-18").trackedDays,0);
  let s=reset(emptyState(),"2026-11-01");s=reset(s,"2026-11-10");
  s=deleteRecord(s,recordsForDay(s,"2026-11-01")[0].id);assert.equal(statistics(s,"2026-11-18").firstDate,"2026-11-10");
  s=deleteRecord(s,recordsForDay(s,"2026-11-10")[0].id);assert.equal(statistics(s,"2026-11-18").totalDays,0);assert.equal(statistics(s,"2026-11-18").current,0);
});
test("跨年和闰年空白日期按日历天数统计，空白月份也纳入",()=>{
  const s=reset(emptyState(),"2023-12-31"),stats=statistics(s,"2024-03-01","2024-02",Date.parse("2024-03-01T08:00:00Z"));
  assert.equal(stats.totalDays,62);assert.equal(stats.current,61);assert.equal(stats.monthTotal,29);assert.equal(stats.ratio,100);
  const c=chartStatistics(s,"2024-03-01");assert.equal(c.points[1].trackedDays,29);assert.equal(c.points[1].count,0);
});
test("月内四周不跨月，四周合计等于月份合计，每周下钻日期无遗漏",()=>{
  let s=emptyState();
  for(const date of ["2024-01-31","2024-02-01","2024-02-07","2024-02-08","2024-02-14","2024-02-15","2024-02-21","2024-02-22","2024-02-28","2024-02-29","2024-02-29","2024-03-01"])s=reset(s,date);
  const monthly=chartStatistics(s,"2024-03-01",{dimension:"monthly",year:2024});
  const weekly=chartStatistics(s,"2024-03-01",monthly.points[1].drilldown);
  assert.equal(weekly.points.length,4);assert.deepEqual(weekly.points.map(p=>p.count),[2,2,2,4]);assert.equal(weekly.total,monthly.points[1].count);assert.equal(weekly.trackedDays,29);
  const dates=[];
  for(const point of weekly.points){const daily=chartStatistics(s,"2024-03-01",point.drilldown);assert.equal(daily.total,point.count);assert.equal(daily.trackedDays,point.trackedDays);dates.push(...daily.points.map(p=>p.start));}
  assert.equal(dates.length,29);assert.equal(new Set(dates).size,29);assert.equal(dates[0],"2024-02-01");assert.equal(dates.at(-1),"2024-02-29");
});
test("第四周覆盖二月、大小月的月底，当前月份仅统计至今天",()=>{
  for(const [year,month,last] of [[2023,2,28],[2024,2,29],[2024,4,30],[2024,1,31]]){
    const date=`${year}-${String(month).padStart(2,"0")}-${last}`,s=reset(emptyState(),date);
    const weekly=chartStatistics(s,date,{dimension:"weekly",year,month});assert.equal(weekly.points[3].end,date);assert.equal(weekly.points[3].count,1);assert.equal(weekly.trackedDays,1);
    const daily=chartStatistics(s,date,{dimension:"daily",year,month,week:4});assert.equal(daily.points.length,last-21);assert.equal(daily.points.at(-1).count,1);
  }
  let s=reset(emptyState(),"2024-02-10");s=reset(s,"2024-02-22");
  const c=chartStatistics(s,"2024-02-23",{dimension:"weekly",year:2024,month:2});assert.equal(c.trackedDays,14);assert.deepEqual(c.points.map(p=>p.trackedDays),[0,5,7,2]);assert.equal(c.total,2);
  s=deleteRecord(s,recordsForDay(s,"2024-02-10")[0].id);assert.equal(chartStatistics(s,"2024-02-23",{dimension:"weekly",year:2024,month:2}).trackedDays,2);
});
test("各层级排除已删除和未来记录，汇总卡片不受下钻影响",()=>{
  let s=reset(emptyState(),"2025-12-31");s=reset(s,"2026-01-03");s=reset(s,"2026-01-03");
  s=deleteRecord(s,recordsForDay(s,"2026-01-03")[0].id);
  const futureId="future_chart_01";s.records[futureId]={id:futureId,date:"2026-01-03",status:"reset",occurredAt:new Date(Date.now()+60000).toISOString(),updatedAt:1,mutationId:"future_mutation"};
  const counts={daily:1,monthly:1,yearly:1,total:2};
  for(const dimension of ["yearly","monthly","weekly","daily"]){const c=chartStatistics(s,"2026-01-03",{dimension,year:2026,month:1,week:1});assert.deepEqual(c.counts,counts);assert.equal(c.total,dimension==="yearly"?2:1);}
  assert.equal(chartStatistics(s,"2026-01-02",{dimension:"monthly",year:2026}).total,0);
  assert.throws(()=>chartStatistics(s,"2026-01-03",{week:5}),/统计范围/);
});
test("新增、修改和导入拒绝未来时间，也不能手动记录没撸",()=>{
  const date=dateKey(),future=new Date(Date.now()+60000).toISOString(),past=new Date(Date.now()-60000).toISOString();
  assert.throws(()=>setRecord(emptyState(),date,"reset",future),/晚于现在/);
  assert.throws(()=>setRecord(emptyState(),shiftDate(date,1),"reset",past),/未来日期/);
  assert.throws(()=>setRecord(emptyState(),date,"clear"),/只需要记录/);
  const s=setRecord(emptyState(),date,"reset",past),id=Object.keys(s.records)[0];
  assert.throws(()=>editRecord(s,id,date,"reset",future),/晚于现在/);
  assert.throws(()=>importBackup(s,{...s,records:{[id]:{...s.records[id],occurredAt:future}}}),/晚于现在/);
  const invalid=validateState({...s,records:{[id]:{...s.records[id],occurredAt:future}}});assert.equal(statistics(invalid).firstDate,null);
  assert.equal(s.records[id].occurredAt,past);
});
test("新的一次记录重新开始计时，删除最新记录后跟随上一条",()=>{
  let s=setRecord(emptyState(),"2026-11-01","reset","2026-11-01T00:00:00Z",1);s=setRecovery(s,"2026-11-01T01:00:00Z",2);
  s=setRecord(s,"2026-11-01","reset","2026-11-01T02:00:00Z",3);
  assert.equal(recoveryProgress(s,Date.parse("2026-11-02T02:00:00Z")).hours,24);assert.equal(recoveryProgress(s,Date.parse("2026-11-02T02:00:00Z")).stage,1);
  const latest=recordsForDay(s,"2026-11-01")[0];s=deleteRecord(s,latest.id,4);assert.equal(recoveryProgress(s,Date.parse("2026-11-02T02:00:00Z")).hours,25);
});
test("密钥使用 192 位随机数，服务地址拒绝非 HTTPS 和 URL 凭证",()=>{
  const keys=new Set(Array.from({length:100},createSyncKey));assert.equal(keys.size,100);for(const key of keys)assert.match(key,SYNC_KEY_PATTERN);
  assert.equal(normalizeApiUrl("https://example.workers.dev/"),"https://example.workers.dev");assert.equal(normalizeApiUrl("http://localhost:8787"),"http://localhost:8787");
  for(const url of ["http://example.com","https://key:secret@example.com","https://example.com/api","https://example.com?key=secret"])assert.throws(()=>normalizeApiUrl(url));
});
