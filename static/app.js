const $ = (id) => document.getElementById(id);
const state = { snapshot: null, job: null, timer: null, busy: false, verify: { active: false }, verifyTimer: null };
const labels = { pending:'대기', running:'수집 중', saved:'저장', skipped:'건너뜀', failed:'오류 · 중지', queued:'준비 중', completed:'완료', stopped:'중지', interrupted:'중단', waiting:'재시작 대기' };
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let noticeTimer;
function notice(text, error=false) { $('notice').textContent=text; $('notice').className=error?'error':''; $('notice').hidden=false; clearTimeout(noticeTimer); noticeTimer=setTimeout(()=>$('notice').hidden=true, error?14000:5000); }
async function api(path, options={}) { const res=await fetch(path,{...options,headers:{'Content-Type':'application/json',...(options.headers||{})}}); if(!res.ok){const err=await res.json().catch(()=>({detail:'요청에 실패했습니다.'}));throw new Error(typeof err.detail==='string'?err.detail:JSON.stringify(err.detail));} return res.json(); }
const post = (path, body={}) => api(path,{method:'POST',body:JSON.stringify(body)});
const del = (path) => api(path,{method:'DELETE'});
function activeJob(){return state.job&&['queued','running','stopping','waiting'].includes(state.job.status);}
function updateControls(){ const locked=Boolean(state.busy||activeJob()||state.verify.active); $('discover-btn').disabled=locked; $('source-url').disabled=locked; document.querySelectorAll('[data-selector]').forEach(el=>el.disabled=locked); $('range-fields').disabled=!state.snapshot||locked; }
function invalidateSource(){ if(!state.snapshot)return; state.snapshot=null; $('source-result').hidden=true; $('chapter-count').textContent='0'; $('chapter-list').innerHTML='<div class="empty-state"><strong>목록을 다시 불러와 주세요.</strong><p>주소 또는 추출 규칙이 변경되었습니다.</p></div>'; updateControls(); }
$('source-url').addEventListener('input',invalidateSource);
$('selectors').addEventListener('input',invalidateSource);
async function switchTab(name){ document.querySelectorAll('.tab-panel').forEach(el=>el.hidden=el.id!==name); document.querySelectorAll('[data-tab]').forEach(el=>el.classList.toggle('active',el.dataset.tab===name)); $('breadcrumb').textContent={collect:'새로운 수집',library:'저장된 작품',history:'작업 기록'}[name]; try{if(name==='library')await loadLibrary();if(name==='history')await loadHistory();}catch(e){notice(e.message,true);} }
document.querySelectorAll('[data-tab]').forEach(el=>el.addEventListener('click',()=>switchTab(el.dataset.tab)));
function selectedChapters(){if(!state.snapshot)return[];if(document.querySelector('[name=range]:checked').value==='all')return state.snapshot.chapters;return state.snapshot.chapters.filter(c=>c.number>=Number($('start').value)&&c.number<=Number($('end').value));}
function renderChapters(){if(!state.snapshot)return;const selected=new Set(selectedChapters().map(c=>c.url));const jobs=new Map((state.job?.items||[]).map(i=>[i.url,i]));$('chapter-list').innerHTML=state.snapshot.chapters.map(c=>`<button type="button" class="chapter-row ${selected.has(c.url)?'':'outside'}" data-number="${c.number}"><span class="number">${c.number}화</span><span class="chapter-title">${esc(c.title)}</span><span class="chapter-status">${jobs.has(c.url)?esc(labels[jobs.get(c.url).status]):'↗'}</span></button>`).join('');$('chapter-count').textContent=state.snapshot.chapters.length;}
document.querySelectorAll('[name=range]').forEach(el=>el.addEventListener('change',()=>{$('custom-range').hidden=el.value!=='custom';renderChapters();}));
['start','end'].forEach(id=>$(id).addEventListener('input',renderChapters));
function showSource(result){
  state.snapshot=result;
  $('source-title').textContent=result.title;
  $('source-meta').textContent=`총 ${result.chapters.length}회차 · ${result.pages}개 목록 페이지`;
  $('source-result').hidden=false;
  $('start').value=result.chapters[0].number;
  $('end').value=result.chapters.at(-1).number;
  $('step2').classList.add('current');
  renderChapters();
}
async function restoreJobSource(job){
  if(state.snapshot?.url===job.url&&Object.entries(job.selectors).every(([k,v])=>state.snapshot.selectors[k]===v))return;
  const token=Symbol();state.restoreToken=token;state.snapshot=null;state.busy=true;
  $('source-url').value=job.url;
  document.querySelectorAll('[data-selector]').forEach(el=>{el.value=job.selectors[el.dataset.selector]||'';});
  updateControls();
  try{
    const result=await api(`/api/jobs/${job.id}/source`);
    if(state.restoreToken!==token||state.job?.id!==job.id)return;
    showSource(result);
    renderJob();
    notice('전체 회차 목록을 복원했습니다. 다음 수집 범위를 지정할 수 있습니다.');
  }catch(e){if(state.restoreToken===token)notice('목록을 복원하지 못했습니다. 위의 목록 불러오기를 눌러 주세요. '+e.message,true);}
  finally{if(state.restoreToken===token){state.busy=false;updateControls();}}
}
$('discover-form').addEventListener('submit',async e=>{e.preventDefault();if(state.busy||activeJob())return;state.busy=true;updateControls();$('discover-btn').textContent='목록 읽는 중…';try{const selectors={};document.querySelectorAll('[data-selector]').forEach(el=>selectors[el.dataset.selector]=el.value);const result=await post('/api/discover',{url:$('source-url').value,selectors});state.job=null;clearTimeout(state.timer);localStorage.removeItem('newt-job');$('progress-card').hidden=true;showSource(result);notice('회차 목록을 불러왔습니다. 먼저 1~2회차로 테스트해 보세요.');}catch(err){notice(err.message,true);}finally{state.busy=false;$('discover-btn').innerHTML='목록 불러오기 <span>→</span>';updateControls();}});
async function preview(number){if(state.busy||activeJob())return;state.busy=true;updateControls();$('preview-btn').textContent='본문 읽는 중…';notice('브라우저에서 본문이 표시될 때까지 기다리고 있습니다.');try{const c=await api(`/api/preview/${state.snapshot.snapshot_id}/${number}`);showPreview(c);}catch(e){notice(e.message,true);}finally{state.busy=false;$('preview-btn').textContent='본문 미리보기';updateControls();}}
function showPreview(c){$('preview-title').textContent=`${c.number}화 · ${c.title}`;$('preview-meta').textContent=`${(c.chars||c.body.length).toLocaleString()}자 · ${c.url}`;$('preview-body').textContent=c.body;if(!$('preview-dialog').open)$('preview-dialog').showModal();}
$('preview-btn').addEventListener('click',()=>{const c=selectedChapters()[0];if(c)preview(c.number);else notice('선택 범위에 회차가 없습니다.',true);});
$('chapter-list').addEventListener('click',e=>{const row=e.target.closest('[data-number]');if(row)preview(Number(row.dataset.number));});
$('close-preview').addEventListener('click',()=>$('preview-dialog').close());
$('preview-dialog').addEventListener('click',e=>{if(e.target===$('preview-dialog')){const r=e.target.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)e.target.close();}});
$('start-btn').addEventListener('click',async()=>{if(!state.snapshot||state.busy||activeJob())return;const custom=document.querySelector('[name=range]:checked').value==='custom';if(custom&&(!$('start').value||!$('end').value||Number($('start').value)>Number($('end').value)))return notice('시작·종료 회차를 올바르게 입력하세요.',true);const delay=Number($('delay').value);if(!Number.isFinite(delay)||delay<1||delay>30)return notice('요청 간격은 1~30초로 입력하세요.',true);state.busy=true;updateControls();try{const job=await post('/api/jobs',{snapshot_id:state.snapshot.snapshot_id,start:custom?Number($('start').value):null,end:custom?Number($('end').value):null,skip_existing:$('skip').checked,delay});followJob(job);}catch(e){notice(e.message,true);}finally{state.busy=false;updateControls();}});
function nextChapterAfterFailure(job){if(!job?.items)return null;const failed=job.items.find(i=>i.status==='failed');if(!failed)return null;const source=state.snapshot?.chapters||job.items;const next=source.find(c=>c.number>failed.number);return next?{failed,next,last:source.at(-1)}:null;}
function followJob(job){state.job=job;localStorage.setItem('newt-job',job.id);renderJob();clearTimeout(state.timer);if(activeJob())state.timer=setTimeout(pollJob,1000);else void restoreJobSource(job);}
function renderVerify(){
  const v=state.verify||{active:false};
  $('verify-banner').hidden=!v.active;
  if(v.active){
    const label=v.label||'브라우저';
    const num=v.chapter_number!=null?`${v.chapter_number}화 `:'';
    $('verify-message').textContent=`${num}인증용 ${label} 창이 열려 있습니다. 열린 창에서 퍼즐·인증을 완료한 뒤 창을 닫거나 아래 버튼을 누르세요.`;
  }
  const hasFailed=Boolean(state.job?.items?.some(i=>i.status==='failed'));
  $('verify-btn').hidden=activeJob()||v.active||!hasFailed;
  $('retry-btn').disabled=Boolean(state.busy||v.active);
  updateControls();
}
async function pollVerify(){
  clearTimeout(state.verifyTimer);
  try{
    const wasActive=Boolean(state.verify.active);
    state.verify=await api('/api/verify/status');
    renderVerify();
    if(state.verify.active){
      state.verifyTimer=setTimeout(pollVerify,1500);
    }else if(wasActive){
      notice('인증 브라우저가 닫혔습니다. 미완료 재시도를 눌러 수집을 이어가세요.');
    }
  }catch(e){
    state.verifyTimer=setTimeout(pollVerify,3000);
  }
}
function renderJob(){const j=state.job;if(!j)return;$('progress-card').hidden=false;$('progress-card').dataset.status=j.status;$('step3').classList.add('current');$('job-status').textContent=labels[j.status]||j.status;$('job-status').className='status-pill'+(j.status==='completed'?' success':'');$('progress-message').textContent=j.status==='waiting'&&j.resume_at?`${j.message} (${Math.max(0,Math.ceil((Date.parse(j.resume_at)-Date.now())/1000))}초 남음)`:j.message;$('recovery-count').textContent=j.recovery_count||0;const count=s=>j.items.filter(i=>i.status===s).length;const done=count('saved')+count('skipped')+count('failed');const percent=Math.round(done/j.items.length*100);$('progress-fraction').textContent=`${done} / ${j.items.length} · ${percent}%`;document.querySelector('.progress-track').setAttribute('aria-valuenow',String(percent));$('progress-fill').style.width=`${done/j.items.length*100}%`;$('saved-count').textContent=count('saved');$('skipped-count').textContent=count('skipped');$('failed-count').textContent=count('failed');$('job-errors').innerHTML=j.items.filter(i=>i.status==='failed'||i.status==='waiting').map(i=>`<div>${i.number}화: ${esc(i.error)}</div>`).join('');$('stop-btn').hidden=!activeJob();$('stop-btn').disabled=false;$('stop-btn').textContent='수집 중지';$('retry-btn').hidden=activeJob()||!j.items.some(i=>['failed','pending','interrupted'].includes(i.status));const nextInfo=nextChapterAfterFailure(j);$('next-range-btn').hidden=activeJob()||!nextInfo;if(nextInfo)$('next-range-btn').textContent=`${nextInfo.next.number}화부터 범위 지정`;$('download-btn').hidden=!j.export_count;$('download-btn').href=`/api/jobs/${j.id}/download`;renderChapters();renderVerify();}
async function pollJob(){try{const wasActive=activeJob();state.job=await api(`/api/jobs/${state.job.id}`);renderJob();if(activeJob()){state.timer=setTimeout(pollJob,1300);}else if(wasActive){void restoreJobSource(state.job);notice(state.job.message,state.job.status==='failed');await refreshCount();}}catch(e){notice('진행 상태를 읽지 못했습니다. 다시 연결합니다. '+e.message,true);state.timer=setTimeout(pollJob,5000);}}
$('stop-btn').addEventListener('click',async()=>{if(!state.job)return;try{await post(`/api/jobs/${state.job.id}/stop`);$('stop-btn').disabled=true;$('stop-btn').textContent='중지 요청됨';notice('현재 회차 처리가 끝나면 중지합니다.');}catch(e){notice(e.message,true);}});
$('verify-btn').addEventListener('click',async()=>{if(!state.job||state.busy||activeJob())return;state.busy=true;renderVerify();$('verify-btn').textContent='브라우저 여는 중…';try{state.verify=await post(`/api/jobs/${state.job.id}/verify`);renderVerify();state.verifyTimer=setTimeout(pollVerify,1500);notice('인증 브라우저 창을 열었습니다. 퍼즐·인증을 마친 뒤 창을 닫아 주세요.');}catch(e){notice(e.message,true);}finally{state.busy=false;$('verify-btn').textContent='인증 브라우저 열기';renderVerify();}});
$('verify-close-btn').addEventListener('click',async()=>{state.busy=true;renderVerify();try{clearTimeout(state.verifyTimer);state.verify=await post('/api/verify/close');renderVerify();notice('인증 브라우저를 닫았습니다.');}catch(e){notice(e.message,true);}finally{state.busy=false;renderVerify();}});
$('verify-resume-btn').addEventListener('click',async()=>{if(!state.job)return;const delay=Number($('delay').value);if(!Number.isFinite(delay)||delay<1||delay>30)return notice('요청 간격은 1~30초로 입력하세요.',true);state.busy=true;renderVerify();try{clearTimeout(state.verifyTimer);state.verify=await post('/api/verify/close');renderVerify();followJob(await post(`/api/jobs/${state.job.id}/retry`,{delay}));}catch(e){notice(e.message,true);}finally{state.busy=false;renderVerify();}});
$('retry-btn').addEventListener('click',async()=>{try{const delay=Number($('delay').value);if(!Number.isFinite(delay)||delay<1||delay>30)return notice('요청 간격은 1~30초로 입력하세요.',true);followJob(await post(`/api/jobs/${state.job.id}/retry`,{delay}));}catch(e){notice(e.message,true);}});
$('next-range-btn').addEventListener('click',()=>{if(!state.snapshot)return notice('전체 회차 목록을 불러오는 중입니다. 잠시 후 다시 눌러 주세요.',true);const info=nextChapterAfterFailure(state.job);if(!info)return notice('다음 회차가 없습니다.',true);const customRadio=document.querySelector('[name=range][value=custom]');customRadio.checked=true;$('custom-range').hidden=false;$('start').value=info.next.number;$('end').value=info.last.number;renderChapters();$('range-card').scrollIntoView({behavior:'smooth',block:'center'});$('start').focus();notice(`${info.failed.number}화를 건너뛰고 ${info.next.number}~${info.last.number}화로 범위를 지정했습니다. 확인 후 수집 시작을 누르세요.`);});
async function refreshCount(){const books=await api('/api/books');$('book-count').textContent=books.length;return books;}
async function loadLibrary(){const books=await refreshCount();$('delete-all-books').hidden=!books.length;$('library-list').innerHTML=books.length?books.map(b=>`<section class="card book-card" data-book-card="${b.id}"><div class="book-header"><div><h3>${esc(b.title)}</h3><p data-book-meta="${b.id}">${b.count}회차 저장 · ${b.chars.toLocaleString()}자</p></div><div class="book-actions"><button class="secondary" data-book="${b.id}">저장된 회차 보기</button><a class="primary" href="/api/books/${b.id}/download">전체 TXT 다운로드 ↓</a><button class="danger" data-delete-book="${b.id}" data-book-title="${esc(b.title)}" data-book-count="${b.count}">작품 삭제</button></div></div><div id="book-${b.id}" class="book-chapters" hidden></div></section>`).join(''):'<div class="card empty-state"><span class="empty-icon">▤</span><strong>저장된 작품이 없습니다.</strong><p>수집이 완료된 회차가 여기에 표시됩니다.</p></div>';}
$('library-list').addEventListener('click',async e=>{try{const delBook=e.target.closest('[data-delete-book]');if(delBook){const id=delBook.dataset.deleteBook,title=delBook.dataset.bookTitle,count=delBook.dataset.bookCount;if(!confirm(`"${title}" 작품과 저장된 ${count}개 회차를 모두 삭제할까요?\n이 작업은 되돌릴 수 없습니다.`))return;delBook.disabled=true;try{const res=await del('/api/books/'+id);document.querySelector(`[data-book-card="${id}"]`)?.remove();const books=await refreshCount();if(!books.length)await loadLibrary();else $('delete-all-books').hidden=false;notice(`"${title}" 작품(${res.deleted_chapters}회차)을 삭제했습니다.`);}finally{delBook.disabled=false;}return;}const delChapter=e.target.closest('[data-delete-chapter]');if(delChapter){const id=delChapter.dataset.deleteChapter,bookId=delChapter.dataset.bookId,label=delChapter.dataset.chapterLabel;if(!confirm(`"${label}" 회차를 삭제할까요?\n이 작업은 되돌릴 수 없습니다.`))return;delChapter.disabled=true;try{const res=await del('/api/chapters/'+id);if(res.book_deleted){document.querySelector(`[data-book-card="${bookId}"]`)?.remove();const books=await refreshCount();if(!books.length)await loadLibrary();notice(`"${label}" 삭제 후 남은 회차가 없어 작품도 함께 삭제했습니다.`);}else{document.querySelector(`[data-chapter-item="${id}"]`)?.remove();const meta=document.querySelector(`[data-book-meta="${bookId}"]`);if(meta)meta.textContent=`${res.remaining}회차 저장 · ${res.remaining_chars.toLocaleString()}자`;const btn=document.querySelector(`[data-delete-book="${bookId}"]`);if(btn)btn.dataset.bookCount=String(res.remaining);notice(`"${label}" 회차를 삭제했습니다.`);}}finally{delChapter.disabled=false;}return;}const b=e.target.closest('[data-book]');if(b){const target=$('book-'+b.dataset.book);if(!target.hidden){target.hidden=true;return;}const chapters=await api(`/api/books/${b.dataset.book}/chapters`);target.innerHTML=chapters.map(c=>`<div class="chapter-item" data-chapter-item="${c.id}"><button type="button" class="chapter-row" data-chapter="${c.id}"><span class="number">${c.number}화</span><span class="chapter-title">${esc(c.title)}</span><span class="chapter-status">${c.chars.toLocaleString()}자</span></button><button type="button" class="chapter-delete" data-delete-chapter="${c.id}" data-book-id="${b.dataset.book}" data-chapter-label="${c.number}화 · ${esc(c.title)}" aria-label="${c.number}화 삭제">삭제</button></div>`).join('');target.hidden=false;}const c=e.target.closest('[data-chapter]');if(c)showPreview(await api('/api/chapters/'+c.dataset.chapter));}catch(err){notice(err.message,true);}});
$('delete-all-books').addEventListener('click',async()=>{if(!confirm('저장된 모든 작품과 회차를 DB에서 삭제할까요?\n이 작업은 되돌릴 수 없습니다.'))return;const btn=$('delete-all-books');btn.disabled=true;try{const res=await del('/api/books');await loadLibrary();notice(`저장된 작품 ${res.deleted_books}개(${res.deleted_chapters}회차)를 모두 삭제했습니다.`);}catch(e){notice(e.message,true);}finally{btn.disabled=false;}});
async function loadHistory(){const jobs=await api('/api/jobs');$('history-list').innerHTML=jobs.length?jobs.map(j=>`<section class="card history-card"><div class="book-header"><div><h3>${esc(j.title)} <span class="status-pill">${esc(labels[j.status]||j.status)}</span></h3><p>${new Date(j.created_at).toLocaleString('ko-KR')} · ${j.items.length}회차<br>${esc(j.message)}</p></div><div class="book-actions"><button class="secondary" data-job="${j.id}">작업 보기</button>${j.export_count?`<a class="primary" href="/api/jobs/${j.id}/download">TXT 다운로드 ↓</a>`:''}</div></div></section>`).join(''):'<div class="card empty-state"><strong>아직 수집 기록이 없습니다.</strong></div>';}
$('history-list').addEventListener('click',async e=>{const el=e.target.closest('[data-job]');if(!el)return;try{followJob(await api('/api/jobs/'+el.dataset.job));switchTab('collect');$('progress-card').scrollIntoView({behavior:'smooth',block:'center'});}catch(err){notice(err.message,true);}});
$('refresh-library').addEventListener('click',()=>loadLibrary().catch(e=>notice(e.message,true)));
$('refresh-history').addEventListener('click',()=>loadHistory().catch(e=>notice(e.message,true)));
async function init(){try{const settings=await api('/api/settings');if(settings.browser?.label){$('browser-env').innerHTML=`<i class="dot"></i> ${esc(settings.browser.label)}`;}const names={title:'작품 제목',row:'회차 행',link:'회차 링크 (행 내부)',number:'회차 번호 (행 내부)',pager:'목록 페이지 이동',content:'본문 영역'};$('selectors').innerHTML=Object.entries(settings.selectors).map(([k,v])=>`<label>${names[k]}<input data-selector="${k}" value="${esc(v)}" spellcheck="false"></label>`).join('');await refreshCount();state.verify=await api('/api/verify/status').catch(()=>({active:false}));const recent=localStorage.getItem('newt-job');if(recent){try{followJob(await api('/api/jobs/'+recent));}catch{localStorage.removeItem('newt-job');}}renderVerify();if(state.verify.active)state.verifyTimer=setTimeout(pollVerify,1500);}catch(e){notice('서버에 연결하지 못했습니다. '+e.message,true);}}init();
