"use strict";
// makeRichText(html, onChange, onRefClick?)
//   onRefClick(insert) — optional. Called when the reference button is pressed.
//   `insert(chipHTML)` inserts the chip at the saved caret position and fires onChange.
window.makeRichText = function (html, onChange, onRefClick) {
  const wrap = document.createElement("div");
  wrap.innerHTML = `
    <div class="rt-toolbar">
      <button type="button" data-cmd="bold" title="Bold"><b>B</b></button>
      <button type="button" data-cmd="italic" title="Italic"><i>I</i></button>
      <button type="button" data-cmd="underline" title="Underline"><u>U</u></button>
      <button type="button" data-cmd="insertUnorderedList" title="Bulleted list">&bull;</button>
      <button type="button" data-cmd="insertOrderedList" title="Numbered list">1.</button>
      <button type="button" data-cmd="createLink" title="Add link">&#128279;</button>
      ${onRefClick ? '<button type="button" data-cmd="xref" title="Insert cross-reference">&sect;</button>' : ""}
    </div>
    <div class="rt-area" contenteditable="true"></div>`;
  const area = wrap.querySelector(".rt-area");
  area.innerHTML = html || "";

  let savedRange = null;
  function saveRange() {
    const sel = window.getSelection();
    if (sel && sel.rangeCount) {
      const r = sel.getRangeAt(0);
      if (area.contains(r.commonAncestorContainer)) savedRange = r.cloneRange();
    }
  }
  area.addEventListener("keyup", saveRange);
  area.addEventListener("mouseup", saveRange);
  area.addEventListener("blur", saveRange);

  function insert(chipHTML) {
    area.focus();
    const sel = window.getSelection();
    if (savedRange) { sel.removeAllRanges(); sel.addRange(savedRange); }
    document.execCommand("insertHTML", false, chipHTML + "&nbsp;");
    savedRange = null;
    onChange(area.innerHTML);
  }

  wrap.querySelectorAll(".rt-toolbar button").forEach(b => {
    b.onmousedown = (e) => e.preventDefault();
    b.onclick = () => {
      const cmd = b.getAttribute("data-cmd");
      if (cmd === "xref") {
        saveRange();
        onRefClick(insert);
        return;
      }
      if (cmd === "createLink") {
        const url = prompt("Link URL", "https://");
        if (url) document.execCommand("createLink", false, url);
      } else {
        document.execCommand(cmd, false, null);
      }
      area.focus();
      onChange(area.innerHTML);
    };
  });
  area.addEventListener("input", () => onChange(area.innerHTML));
  return wrap;
};
