// 使用說明：第一次安裝會自動打開，之後從工具列視窗的「使用說明」進來。
import { messageNodes, rescueNode, send } from './ui.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const { version } = chrome.runtime.getManifest();
if (params.has('new')) $('title').textContent = '安裝完成了！';
if (params.has('updated')) $('title').textContent = `✓ 更新好了，現在是 ${version} 版`;

// 裝好或更新以前就開著的網頁，裡面沒有（新的）檢查程式，要重新整理才有
$('reload').hidden = !(params.has('new') || params.has('updated'));

// 盾牌圖示釘好了沒：釘好就直接打勾，不用再叫人去按一次
$('pinImg').src = /\bEdg\//.test(navigator.userAgent) ? 'img/pin-edge.png' : 'img/pin.png';
async function renderPin() {
  let pinned = false;
  try { pinned = (await chrome.action.getUserSettings()).isOnToolbar; } catch { /* 舊版瀏覽器查不到，就照樣教 */ }
  $('pinBox').hidden = pinned;
  $('pinOk').hidden = !pinned;
}
renderPin();
if (chrome.action.onUserSettingsChanged) chrome.action.onUserSettingsChanged.addListener(renderPin);
window.addEventListener('focus', renderPin);
$('rescue').replaceChildren(rescueNode());

// 框框裡先放一則例子。要貼自己的訊息時，例子要整個換掉：接在後面的話，正常的訊息也會被說成詐騙
let demo = true;
const box = $('tryInput');
const clearResult = () => { $('tryResult').replaceChildren(); $('srStatus').textContent = ''; };
const dropDemo = () => { if (!demo) return; demo = false; box.value = ''; clearResult(); };
box.addEventListener('pointerdown', dropDemo);
box.addEventListener('beforeinput', dropDemo);
box.addEventListener('input', clearResult);
box.addEventListener('paste', (e) => {
  const cd = e.clipboardData;
  const plain = cd ? cd.getData('text/plain') : '';
  if (!plain) return;
  e.preventDefault();
  const lib = globalThis.OUG_hiddenLinks; // 從信件複製時，按鈕背後的連結也要一起檢查
  const hidden = lib ? lib.hiddenLinksInHtml(cd.getData('text/html'), plain) : [];
  demo = false;
  box.value = hidden.length ? `${plain}\n${hidden.map((x) => `〔隱藏連結〕 ${x}`).join('\n')}` : plain;
  $('tryBtn').click();
});

$('tryBtn').addEventListener('click', async () => {
  const text = box.value.trim();
  if (!text) { $('tryInput').focus(); return; }
  const r = await send({ type: 'assessMessage', text });
  const { nodes, verdict } = messageNodes(r);
  $('tryResult').replaceChildren(...nodes.filter(Boolean));
  $('srStatus').textContent = `檢查完成：${verdict.title}。${verdict.todo}`;
});
