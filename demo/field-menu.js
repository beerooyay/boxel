// Keep tab selection separate from focus so gamepad and keyboard can
// both step down into the current panel without traversing inactive tabs.
export function bindFieldMenu(menu, read, save, setVolume) {
  const tabs = [...menu.querySelectorAll('[role=tab]')];
  let selected = 0;
  function select(index, focus = true) {
    selected = (index + tabs.length) % tabs.length;
    tabs.forEach((tab, i) => {
      tab.setAttribute('aria-selected', String(i === selected));
      tab.tabIndex = i === selected ? 0 : -1;
      document.getElementById(tab.getAttribute('aria-controls')).hidden = i !== selected;
    });
    if (focus) tabs[selected].focus();
  }
  tabs.forEach((tab, i) => {
    tab.onclick = () => select(i);
    tab.onkeydown = event => {
      const dest = {ArrowLeft:i-1, ArrowRight:i+1, Home:0, End:tabs.length-1}[event.key];
      if (dest === undefined) return;
      event.preventDefault();
      select(dest);
    };
  });
  select(0, false);
  const preferences = {};
  function setting(id, initial, values, apply) {
    const field = document.getElementById(id);
    for (const n of values) field.add(new Option(n === 0 ? 'Off' : n + '%', n));
    field.value = read(id) ?? initial;
    if (field.selectedIndex < 0) field.value = initial;
    field.onchange = () => { save(id, field.value); apply(field.value); };
    apply(field.value);
  }
  setting('lookSpeed', 100, [25,50,75,90,100,110,125,150,175,200], v => preferences.speed = v/100);
  setting('lookAxis', 1, [], v => preferences.vertical = Number(v));
  setting('soundLevel', 100, Array.from({length:11}, (_,i)=>i*10), v => {
    preferences.volume = v/100;
    setVolume(preferences.volume);
  });
  setting('promptMode', 'compact', [], v => document.getElementById('pad').dataset.prompts = v);
  return preferences;
}
