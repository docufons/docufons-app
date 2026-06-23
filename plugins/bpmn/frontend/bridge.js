"use strict";
(function () {
  const CHANNEL="docufons:model-plugin",PROTOCOL_VERSION=1,PLUGIN_ID="bpmn";
  let instanceId=null,initialized=false,aiSequence=0,historySequence=0;
  function send(type,payload,requestId){parent.postMessage({channel:CHANNEL,protocolVersion:PROTOCOL_VERSION,pluginId:PLUGIN_ID,instanceId,type,requestId:requestId||null,payload:payload||{}},location.origin);}
  window.BusinessProcessHost={
    dirty:value=>{if(initialized)send("plugin:dirty",{dirty:!!value});},
    ai:(skill,prompt,modelText)=>send("plugin:ai-request",{skill,prompt,modelText},(instanceId||PLUGIN_ID)+":ai:"+(++aiSequence)),
    history:(scope,limit,purpose)=>{const requestId=(instanceId||PLUGIN_ID)+":history:"+(++historySequence);send("plugin:ai-history-request",{scope,limit,purpose},requestId);return requestId;},
    feedback:(interactionId,verdict,kept)=>send("plugin:feedback",{interactionId,verdict,kept}),
    returnToOrigin:()=>send("plugin:return-to-origin")
  };
  document.getElementById("backBtn").onclick=()=>send("plugin:return-to-origin");
  document.getElementById("saveBtn").onclick=()=>send("plugin:save");
  window.addEventListener("message",event=>{
    const msg=event.data;
    if(event.origin!==location.origin||event.source!==parent||!msg||msg.channel!==CHANNEL||msg.protocolVersion!==PROTOCOL_VERSION||msg.pluginId!==PLUGIN_ID)return;
    if(msg.type==="host:initialize"){instanceId=msg.instanceId;window.BusinessProcessEditor.load(msg.payload||{});initialized=true;send("plugin:initialized",{specVersion:2,capabilities:["origin-context","ai","feedback","canvas-layout"]});}
    else if(!instanceId||msg.instanceId!==instanceId)return;
    else if(msg.type==="host:get-state")send("plugin:state",{title:window.BusinessProcessEditor.getTitle(),spec:window.BusinessProcessEditor.getSpec(),preview:window.BusinessProcessEditor.getSVG(),dirty:window.BusinessProcessEditor.isDirty()},msg.requestId);
    else if(msg.type==="host:set-title")window.BusinessProcessEditor.setTitle(msg.payload&&msg.payload.title);
    else if(msg.type==="host:set-spec")window.BusinessProcessEditor.setSpec(msg.payload&&msg.payload.spec);
    else if(msg.type==="host:mark-saved"){window.BusinessProcessEditor.markSaved();send("plugin:dirty",{dirty:false});}
    else if(msg.type==="host:ai-result")window.BusinessProcessEditor.showAiResult(msg.payload&&msg.payload.result);
    else if(msg.type==="host:ai-history-result")window.BusinessProcessEditor.showAiHistory(Object.assign({},msg.payload||{},{requestId:msg.requestId}));
    else if(msg.type==="host:destroy")window.BusinessProcessEditor.destroy();
  });
  send("plugin:ready",{specVersion:2});
})();
