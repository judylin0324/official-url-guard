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

$('tryBtn').addEventListener('click', async () => {
  const text = $('tryInput').value.trim();
  if (!text) { $('tryInput').focus(); return; }
  const r = await send({ type: 'assessMessage', text });
  const { nodes, verdict } = messageNodes(r);
  $('tryResult').replaceChildren(...nodes.filter(Boolean));
  $('srStatus').textContent = `檢查完成：${verdict.title}。${verdict.todo}`;
});
