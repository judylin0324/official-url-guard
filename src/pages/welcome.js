// 使用說明：第一次安裝會自動打開，之後從工具列視窗的「使用說明」進來。
import { messageNodes, rescueNode, send } from './ui.js';

const $ = (id) => document.getElementById(id);
if (new URLSearchParams(location.search).has('new')) $('title').textContent = '安裝完成了！';
$('rescue').replaceChildren(rescueNode());

$('tryBtn').addEventListener('click', async () => {
  const text = $('tryInput').value.trim();
  if (!text) { $('tryInput').focus(); return; }
  const r = await send({ type: 'assessMessage', text });
  const { nodes, verdict } = messageNodes(r);
  $('tryResult').replaceChildren(...nodes.filter(Boolean));
  $('srStatus').textContent = `檢查完成：${verdict.title}。${verdict.todo}`;
});
