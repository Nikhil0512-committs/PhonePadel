export function pastedCode(text:string,digits:boolean) {
  const value=text.trim();
  const invite=value.match(digits?/[?&]doubles=(\d{6})(?:[&#]|$)/:/[?&]join=([a-z]{4})(?:[&#]|$)/i);
  if(invite) return invite[1]!.toUpperCase();
  const code=value.replace(/[\s-]/g,'');
  return (digits?/^\d{6}$/:/^[a-z]{4}$/i).test(code)?code.toUpperCase():null;
}

// Normalize only the changed text. Reassigning .value unconditionally moves the caret.
export function bindRoomCode(input:HTMLInputElement, digits:boolean, change:(code:string)=>void) {
  const clean=(s:string)=>digits?s.replace(/[^0-9]/g,'').slice(0,6):s.replace(/[^a-zA-Z]/g,'').toUpperCase().slice(0,4);
  const normalize=()=>{
    const raw=input.value, value=clean(raw);
    if(raw!==value) {
      const offset=clean(raw.slice(0,input.selectionStart??raw.length)).length;
      input.value=value;
      input.setSelectionRange(offset,offset);
    }
    change(value);
  };
  input.oninput=e=>{if(!(e as InputEvent).isComposing) normalize();};
  input.addEventListener('compositionend',normalize);
  const paste=input.parentElement?.querySelector<HTMLButtonElement>('[data-paste-code]');
  if(paste) {
    paste.hidden=!navigator.clipboard?.readText;
    paste.onclick=async()=>{
      try {
        const code=pastedCode(await navigator.clipboard.readText(),digits);
        if(!input.isConnected) return;
        if(code) {
          input.value=code;
          normalize();
          paste.textContent='Paste';
        } else paste.textContent='Check code';
      } catch {paste.textContent='Paste manually';}
      input.focus();
    };
  }
  input.onpaste=e=>{
    const text=e.clipboardData?.getData('text');
    if(!text) return;
    e.preventDefault();
    const code=pastedCode(text,digits)??clean(text);
    if(code.length===input.maxLength) input.value=code;
    else input.setRangeText(code,input.selectionStart??0,input.selectionEnd??0,'end');
    normalize();
  };
}

// Keep the current selection through unavoidable screen transitions.
export function rememberCode(input:HTMLInputElement|null) {
  const focused=input && document.activeElement===input;
  const start=input?.selectionStart, end=input?.selectionEnd, direction=input?.selectionDirection;
  return (next:HTMLInputElement|null)=>{
    if(!next || !input) return;
    next.value=input.value;
    if(!focused) return;
    next.focus({preventScroll:true});
    next.setSelectionRange(start??0,end??0,direction??'none');
  };
}
