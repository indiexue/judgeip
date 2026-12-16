/* Local presentation of the completed report. No service connectivity probes. */
(function () {
  'use strict';
  const find = selector => document.querySelector(selector);
  const conclusion = find('[data-conclusion]');
  if (!conclusion) return;
  const locale = document.documentElement.lang.split('-')[0];
  const t = (zh, en, ja, ko) => ({ zh, en, ja, ko }[locale] || en);
  const lifecycle = new AbortController();
  const options = { signal: lifecycle.signal };
  const node = (tag, text, cls) => {
    const el = document.createElement(tag);
    el.textContent = text;
    if (cls) el.className = cls;
    return el;
  };
  const reasons = {
    region: t('该地区可能不受支持。', 'This region may be restricted.', '地域制限の可能性があります。', '지역 제한 가능성이 있습니다.'),
    missing: t('数据不足，无法确认。', 'Insufficient evidence to confirm access.', '判断材料が不足しています。', '판단할 정보가 부족합니다.'),
    threat: t('发现威胁或名单记录。', 'A threat or blocklist record was found.', '脅威やリスト登録の記録があります。', '위협 또는 차단 기록이 있습니다.'),
    proxy: t('检测到代理标记。', 'A proxy flag was detected.', 'プロキシの記録があります。', '프록시 표시가 있습니다.'),
    hosting: t('共享机房或 CDN 出口可能受限。', 'Hosting or CDN exits may face restrictions.', 'ホスティングや CDN 回線は制限される場合があります。', '호스팅이나 CDN 회선은 제한될 수 있습니다.'),
    origin: t('注册国与定位不一致。', 'Registration and location differ.', '登録国と現在地が異なります。', '등록 국가와 위치가 다릅니다.'),
    type: t('非住宅或移动网络。', 'Outside residential or mobile networks.', '住宅・モバイル回線以外です。', '가정용 또는 모바일 회선이 아닙니다.'),
    score: t('评分低于参考值 ', 'Score below our threshold of ', 'スコアが目安を下回ります ', '점수가 기준 미만입니다 '),
    pass: t('地区与网络符合参考条件。', 'Region and network meet our criteria.', '地域と回線が目安を満たしています。', '지역과 회선이 참고 기준을 충족합니다.')
  };

  function showEstimates(items) {
    find('[data-estimates]').hidden = !items.length;
    find('[data-services]').replaceChildren(...items.map(item => {
      const card = node('article', '');
      const label = item.risk ? t('有风险', 'At risk', 'リスクあり', '위험 있음') : t('可用', 'Usable', '利用可', '사용 가능');
      card.append(node('strong', item.name), node('span', label, 'tag tag--' + (item.risk ? 'warn' : 'ok')),
        node('p', reasons[item.reason] + (item.reason === 'score' ? item.minScore : '')));
      return card;
    }));
  }

  function showIssues(info, isSelf, items) {
    const issues = [];
    const all = items.map(x => x.name).join(', ');
    const env = isSelf && find('#env-consistency')?.dataset;
    const affected = reason => items.filter(x => x.reason === reason).map(x => x.name).join(', ');
    function add(title, fix, impact = all) {
      const row = node('li', '');
      row.append(node('strong', title), node('div', t('怎么修 · ', 'Fix · ', '対処 · ', '해결 · ') + fix),
        node('small', t('可能影响 · ', 'May affect · ', '影響先 · ', '영향 · ') + impact));
      issues.push(row);
    }
    if ((info.score != null && info.score < 68) || affected('score')) {
      add(t('评分偏低', 'Low score', '低スコア', '낮은 점수'),
        t('核对下方扣分项和缺失来源后复测。', 'Review deductions and missing sources, then retest.', '減点項目と未取得の情報を確認して再測定してください。', '감점 항목과 누락된 출처를 확인하고 재검사하세요.'), affected('score') || all);
    }
    if (info.isDatacenter || ['hosting', 'cdn'].includes(info.usageType)) add(reasons.hosting,
      t('核对服务是否接受托管网络。', 'Check each service’s hosting policy.', '各サービスの回線条件を確認してください。', '서비스별 호스팅 정책을 확인하세요.'));
    if (info.ipOrigin?.status === 'broadcast') add(reasons.origin,
      t('请运营商核对注册和定位资料。', 'Ask the provider to verify both records.', '回線事業者に登録情報の確認を依頼してください。', '통신사에 등록 정보와 위치 확인을 요청하세요.'), 'TikTok, Netflix');
    if (info.isProxy) add(reasons.proxy, t('检查系统代理和 VPN 设置。', 'Review proxy and VPN settings.', 'プロキシと VPN 設定を確認してください。', '프록시 및 VPN 설정을 확인하세요.'));
    if (info.hasThreat || info.dnsblListed?.length || info.reputationChecks?.some(x => x.status === 'listed')) add(reasons.threat,
      t('核实名单，排查异常流量后申请复核。', 'Check the listing, resolve abuse and request review.', '登録元を確認し、不正通信を解消して再審査を依頼してください。', '차단 내역과 이상 트래픽을 확인하고 재검토를 요청하세요.'));
    if (affected('region')) add(reasons.region, t('查阅服务的地区政策。', 'Review service availability in your region.', '公式の対応地域を確認してください。', '공식 지원 지역을 확인하세요.'), affected('region'));
    if (affected('type')) add(reasons.type, t('向运营商确认网络用途。', 'Confirm the network type with your provider.', '回線種別を確認してください。', '통신사에 회선 유형을 확인하세요.'), affected('type'));
    if (env?.tzMismatch === 'true') add(t('时区不一致', 'Time zone mismatch', 'タイムゾーン不一致', '시간대 불일치'),
      t('核对系统自动时区及 IP 定位。', 'Check automatic time zone and IP location.', '自動タイムゾーンと IP 位置情報を確認してください。', '자동 시간대와 IP 위치를 확인하세요.'), 'Claude, ChatGPT, Gemini, Grok');
    if (env?.langMismatch === 'true') add(t('语言地区不一致', 'Locale mismatch', '言語地域の不一致', '언어 지역 불일치'),
      t('确认浏览器语言符合本人的偏好。', 'Verify your preferred browser language.', 'ブラウザーの優先言語を確認してください。', '브라우저 언어 설정을 확인하세요.'), 'Claude, Gemini, TikTok');
    const details = find('[data-issues]');
    details.hidden = !issues.length;
    details.querySelector('ul').replaceChildren(...issues);
    find('[data-outcome]').textContent = issues.length
      ? t('有 ' + issues.length + ' 个隐患需要核对', issues.length + ' potential issues to review', '確認が必要な項目は ' + issues.length + ' 件です', '확인이 필요한 항목 ' + issues.length + '개')
      : info.score == null || affected('missing') || info.reputationCoverage !== 'complete'
        ? t('证据有限，暂不能确认风险', 'Limited evidence. Risk remains uncertain.', '情報不足のため判断を保留します', '정보 부족으로 위험 판단을 보류합니다')
        : t('已查项目未见明显风险', 'No obvious risks in the checks performed', '確認項目に目立ったリスクはありません', '검사한 항목에서 뚜렷한 위험이 없습니다');
  }

  function syncPromotionLayout() {
    const layout = find('[data-report-layout]');
    const mobileSlot = find('[data-promo-mobile-slot]');
    const wrap = find('.wrap--wide');
    const content = layout?.querySelector('.report-layout__content');
    const wideViewport = window.matchMedia('(min-width: 1280px)').matches;
    const visibleSides = { left: false, right: false };
    for (const side of ['left', 'right']) {
      const rail = find(`[data-promo-rail="${side}"]`);
      const hasVisibleCard = Boolean(rail?.querySelector('[data-recommendations]:not([hidden])'));
      if (rail) rail.hidden = !hasVisibleCard;
      visibleSides[side] = hasVisibleCard;
    }

    const hasPromotions = visibleSides.left || visibleSides.right;
    const viewportWidth = document.documentElement.clientWidth;
    let useSidebar = false;
    let sidebarLayoutWidth = 0;
    if (wideViewport && hasPromotions && content && wrap) {
      const contentBox = content.getBoundingClientRect();
      const wrapStyle = getComputedStyle(wrap);
      const leftPadding = Number.parseFloat(wrapStyle.paddingLeft) || 0;
      const rightPadding = Number.parseFloat(wrapStyle.paddingRight) || 0;
      const gap = 24;
      const minimumRailWidth = 180;
      const availableLeft = contentBox.left - leftPadding - gap;
      const availableRight = viewportWidth - contentBox.right - rightPadding - gap;
      useSidebar = Math.min(availableLeft, availableRight) >= minimumRailWidth;
      sidebarLayoutWidth = viewportWidth - leftPadding - rightPadding;
    }

    const target = useSidebar ? layout : mobileSlot;
    for (const side of ['left', 'right']) {
      const rail = find(`[data-promo-rail="${side}"]`);
      if (rail && target && rail.parentElement !== target) target.append(rail);
      layout?.classList.toggle(`has-promo-${side}`, useSidebar && visibleSides[side]);
    }
    if (layout) {
      if (useSidebar) layout.style.width = `${sidebarLayoutWidth}px`;
      else layout.style.removeProperty('width');
    }
    mobileSlot?.classList.toggle('is-active', hasPromotions && !useSidebar);
  }

  syncPromotionLayout();
  window.addEventListener('resize', syncPromotionLayout, options);

  // Reuse the self-check's ICE, locale and dual-stack observations. Only enrich
  // the resolver and the other address family, never addresses from local history.
  let observer;
  let run = 0;
  const recent = new Map();
  function cached(key, load) {
    const entry = recent.get(key);
    if (entry && Date.now() < entry.expires) return entry.promise;
    if (recent.size >= 24) recent.delete(recent.keys().next().value);
    const record = { expires: Date.now() + 60000 };
    record.promise = load().catch(() => null).then(value => {
      if (!value) record.expires = Date.now() + 30000;
      return value;
    });
    recent.set(key, record);
    return record.promise;
  }

  function selfChecks(info, self) {
    const seq = ++run;
    observer?.disconnect();
    const panel = find('[data-leak-summary]');
    panel.hidden = !self || info.isBogon;
    if (panel.hidden) return;
    const grid = find('[data-leak-grid]');
    const probe = window.IpcxProbe;
    const env = find('#env-consistency').dataset;
    const net = find('[data-homenet]');
    const rtc = find('[data-env-webrtc]');
    const pending = t('检测中', 'Checking', '確認中', '확인 중');
    const unknown = t('无法判断', 'Unknown', '判定不可', '판단 불가');
    const match = t('一致', 'Match', '一致', '일치');
    const warning = t('需核对', 'Review', '要確認', '확인 필요');
    const missing = t('缺少可比数据。', 'No comparable data.', '比較データがありません。', '비교할 정보가 없습니다.');
    grid.replaceChildren();
    function tile(name) {
      const card = node('article', '');
      grid.append(card);
      return (ok, message) => {
        if (seq !== run || !panel.isConnected) return;
        const label = ok == null ? (message ? unknown : pending) : ok ? match : warning;
        card.replaceChildren(node('strong', name), node('span', label, 'tag tag--' + (ok == null ? 'muted' : ok ? 'ok' : 'warn')), node('p', message || '…'));
      };
    }
    const webrtc = tile('WebRTC');
    const dns = tile('DNS');
    const dual = tile('IPv4 / IPv6');
    const zone = tile(t('时区', 'Time zone', 'タイムゾーン', '시간대'));
    const language = tile(t('语言', 'Language', '言語', '언어'));
    zone(env.canCompareTz === 'true' ? env.tzMismatch !== 'true' : null,
      env.canCompareTz === 'true' ? env.browserTz + ' / ' + info.timezone : missing);
    language(env.canCompareLang === 'true' ? env.langMismatch !== 'true' : null,
      env.canCompareLang === 'true' ? navigator.language + ' / ' + info.countryCode : missing);
    function enrich(ip) {
      if (!probe?.ipKey(ip) || seq !== run) return null;
      return cached('geo:' + ip, async () => {
        const res = await fetch('/api/ipinfo?ip=' + encodeURIComponent(ip), { signal: AbortSignal.timeout(12000) });
        if (!res.ok) return null;
        const body = await res.json();
        return body.ok ? body.info : null;
      });
    }
    dns();
    cached('dns:' + info.ip, async () => probe.ednsProbe()).then(async resolver => {
      const result = resolver && await enrich(resolver.ip);
      if (!result?.countryCode || !info.countryCode) return dns(null, missing);
      const same = result.countryCode === info.countryCode;
      dns(same, t('解析器与出口地区', 'Resolver and exit regions', 'DNS と出口の地域', 'DNS와 출구 지역') + ' · ' + result.countryCode + ' / ' + info.countryCode);
    });
    let pairKey;
    async function refresh() {
      const status = rtc.dataset.status;
      if (status === 'pending') webrtc();
      else if (status === 'match') webrtc(true, t('公网地址与出口一致。', 'Public IP matches the exit.', '公開 IP が出口と一致。', '공인 IP가 출구와 일치합니다.'));
      else if (status === 'leak') webrtc(false, t('同协议出口不同，疑似泄露。', 'Different same-family exit. Possible leak.', '同じ方式の出口が異なります。', '동일 프로토콜의 출구가 다릅니다.'));
      else webrtc(null, missing);
      if (!net || !probe) return dual(null, missing);
      const { stackV4: v4, stackV6: v6 } = net.dataset;
      if (v4 === undefined) return dual();
      if (!v4 || !v6 || ![v4, v6].some(ip => probe.sameIp(ip, info.ip))) return dual(null, missing);
      if (pairKey === v4 + '/' + v6) return;
      pairKey = v4 + '/' + v6;
      const key = pairKey;
      dual();
      const other = await enrich(info.version === 4 ? v6 : v4);
      if (key !== pairKey) return;
      if (!info.asn || !other?.asn || !info.countryCode || !other.countryCode) return dual(null, missing);
      dual(info.asn === other.asn && info.countryCode === other.countryCode,
        [info, other].sort((a, b) => a.version - b.version).map(x => x.countryCode + ' AS' + x.asn).join(' / '));
    }
    observer = new MutationObserver(refresh);
    observer.observe(rtc, { attributes: true, attributeFilter: ['data-status'] });
    if (net) observer.observe(net, { attributes: true, attributeFilter: ['data-stack-v4', 'data-stack-v6'] });
    refresh();
    setTimeout(() => {
      if (seq === run && net?.dataset.stackV4 === undefined) dual(null, missing);
    }, 16000);
  }

  function receiptPng(info, masked) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onerror = reject;
      image.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = image.naturalWidth * 2;
          canvas.height = image.naturalHeight * 2;
          canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
          canvas.toBlob(blob => blob ? resolve(blob) : reject(), 'image/png');
        } catch (error) { reject(error); }
      };
      image.src = (locale === 'zh' ? '' : '/en') + '/card.svg?ip=' + encodeURIComponent(info.ip) + (masked ? '&mask=1' : '');
    });
  }
  async function copy(button, image) {
    if (!current || find('#ip-hero').classList.contains('is-loading')) return;
    const masked = window.JudgeMask?.isMasked();
    if (button.disabled) return;
    button.disabled = true;
    const label = button.textContent;
    try {
      if (image) {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': receiptPng(current, masked) })]);
      } else {
        const ip = masked ? window.JudgeMask.maskIp(current.ip) : current.ip;
        await navigator.clipboard.writeText(['JudgeIP', ip, current.asnCode, current.countryCode,
          window.JudgeNetworkLabel(current), current.score == null ? '' : current.score + '/99',
          find('[data-outcome]').textContent].filter(Boolean).join(' · '));
      }
      button.textContent = t('已复制', 'Copied', 'コピー済み', '복사됨');
    } catch {
      button.textContent = t('复制失败', 'Copy failed', 'コピー失敗', '복사 실패');
    }
    setTimeout(() => { button.textContent = label; button.disabled = false; }, 1500);
  }
  const summary = find('[data-copy-summary]');
  const image = find('[data-copy-image]');
  summary.addEventListener('click', () => copy(summary, false));
  image.addEventListener('click', () => copy(image, true));
  document.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.isComposing || event.repeat || event.altKey || event.ctrlKey || event.metaKey ||
        event.target.isContentEditable || event.target.closest('input,textarea,select,[role="textbox"],[role="dialog"]')) return;
    const key = event.key.toLowerCase();
    if (!['/', 'm', 'c'].includes(key)) return;
    event.preventDefault();
    if (key === '/') find('[data-ip-search-input]').focus();
    if (key === 'm') find('[data-mask-toggle]').click();
    if (key === 'c') summary.click();
  }, options);

  let current;
  function render(detail) {
    const info = detail.info;
    if (detail.fresh) recent.clear();
    current = info;
    const items = info.serviceEstimates || [];
    conclusion.hidden = info.isBogon || info.lookupStatus === 'limited';
    showEstimates(items);
    selfChecks(info, detail.isSelf);
    const highRisk = info.hasThreat || info.isProxy || (info.score != null && info.score < 68);
    const showRecommendations = !conclusion.hidden && !(info.score >= 80) && (highRisk || info.isDatacenter || info.usageType === 'hosting');
    document.querySelectorAll('[data-recommendations]').forEach(card => { card.hidden = !showRecommendations; });
    syncPromotionLayout();
    if (!conclusion.hidden) showIssues(info, detail.isSelf, items);
    else find('[data-outcome]').textContent = '';
  }

  window.addEventListener('judgeip:report', event => render(event.detail), options);
  document.addEventListener('judgeip:before-swap', () => {
    run++;
    observer?.disconnect();
    lifecycle.abort();
  }, { once: true });
  const last = window.__judgeipLastReport;
  if (last?.url === location.pathname + location.search) render(last);
})();
