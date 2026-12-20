// shared capture wrapper — grabs the WebGL canvas after a wrapped rAF frame
// (compositor screenshot paths starve under swiftshader)
() => {
  window.__mpFrames = 0;
  window.__mpShot = null;
  window.requestAnimationFrame = (function(orig){
    return function(cb){
      return orig(function(t){
        setTimeout(function(){
          cb(t);
          window.__mpFrames++;
          if (window.__mpFrames >= 1 && !window.__mpShot) {
            try {
              const c = document.getElementById('scene') || document.querySelector('canvas');
              window.__mpShot = c.toDataURL('image/png');
            } catch(e) { window.__mpShot = 'ERR:' + e; }
          }
        }, 400);
      });
    };
  })(window.requestAnimationFrame.bind(window));
}
