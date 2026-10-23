/* Access-code page.
   Valid codes are stored only as SHA-256 hashes of the normalized code
   (uppercase, letters and digits only). To add a code, append its hash to CODE_HASHES.
   Note: this is a front door on a static site, not real security. */
(function () {
  "use strict";
  var CODE_HASHES = [
    "44257b46e46494efb498e6a68c0831e6289d7f81f564c1aee2080afa89ab99cc"
  ];
  var DESTINATION = "research/";

  // Compact SHA-256 (works without HTTPS, unlike crypto.subtle).
  function sha256(ascii) {
    function rr(v, n) { return (v >>> n) | (v << (32 - n)); }
    var maxWord = Math.pow(2, 32), result = "", words = [], bitLen = ascii.length * 8;
    var hash = [], k = [], primeCounter = 0, isComposite = {};
    for (var c = 2; primeCounter < 64; c++) {
      if (!isComposite[c]) {
        for (var m = 0; m < 313; m += c) isComposite[m] = c;
        hash[primeCounter] = (Math.pow(c, 0.5) * maxWord) | 0;
        k[primeCounter++] = (Math.pow(c, 1 / 3) * maxWord) | 0;
      }
    }
    hash = hash.slice(0, 8);
    ascii += "\x80";
    while (ascii.length % 64 - 56) ascii += "\x00";
    for (var i = 0; i < ascii.length; i++) words[i >> 2] |= ascii.charCodeAt(i) << ((3 - i) % 4) * 8;
    words[words.length] = (bitLen / maxWord) | 0;
    words[words.length] = bitLen;
    for (var j = 0; j < words.length;) {
      var w = words.slice(j, j += 16), oldHash = hash;
      hash = hash.slice(0, 8);
      for (var t = 0; t < 64; t++) {
        var w15 = w[t - 15], w2 = w[t - 2], a = hash[0], e = hash[4];
        var temp1 = hash[7] + (rr(e, 6) ^ rr(e, 11) ^ rr(e, 25)) + ((e & hash[5]) ^ (~e & hash[6])) + k[t] +
          (w[t] = t < 16 ? w[t] : (w[t - 16] + (rr(w15, 7) ^ rr(w15, 18) ^ (w15 >>> 3)) + w[t - 7] + (rr(w2, 17) ^ rr(w2, 19) ^ (w2 >>> 10))) | 0);
        var temp2 = (rr(a, 2) ^ rr(a, 13) ^ rr(a, 22)) + ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));
        hash = [(temp1 + temp2) | 0].concat(hash);
        hash[4] = (hash[4] + temp1) | 0;
        hash.length = 8;
      }
      for (var h = 0; h < 8; h++) hash[h] = (hash[h] + oldHash[h]) | 0;
    }
    for (var x = 0; x < 8; x++) for (var y = 3; y + 1; y--) { var b = (hash[x] >> (y * 8)) & 255; result += (b < 16 ? "0" : "") + b.toString(16); }
    return result;
  }
  window.__irSha256 = sha256;

  function normalize(code) { return String(code).toUpperCase().replace(/[^A-Z0-9]/g, ""); }

  var form = document.getElementById("codeForm");
  if (!form) return;
  var input = document.getElementById("code");
  var msg = document.getElementById("codeMsg");
  var box = document.getElementById("codeBox");

  input.addEventListener("input", function () { box.classList.remove("bad"); msg.textContent = ""; msg.className = "code-msg"; });

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    var code = normalize(input.value);
    if (!code) { msg.textContent = "Enter your access code to continue."; msg.className = "code-msg err"; input.focus(); return; }
    if (CODE_HASHES.indexOf(sha256(code)) >= 0) {
      try { localStorage.setItem("ir_access", "1"); } catch (err) { /* storage blocked: continue anyway */ }
      box.classList.add("ok");
      msg.textContent = "Code accepted. Opening the research…";
      msg.className = "code-msg ok";
      setTimeout(function () { window.location.href = DESTINATION; }, 900);
    } else {
      box.classList.remove("bad"); void box.offsetWidth; box.classList.add("bad");
      msg.textContent = "That code isn't valid. Check it and try again.";
      msg.className = "code-msg err";
      input.select();
    }
  });
})();
