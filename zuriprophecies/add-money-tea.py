import base64, subprocess, pathlib

root = pathlib.Path.home() / "workspace/museprojects/zuriprophecies"
src = root / "assets/media-generation-product-photo-for-a-spiritual-0-3f4eb8ba-bd64-4389-9624-79c33a38b7a1.webp"
small = root / "assets/money-tea.webp"
subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", str(src), "-vf", "scale=800:-1", "-c:v", "libwebp", "-quality", "72", str(small)], check=True)
b64 = base64.b64encode(small.read_bytes()).decode()

html_path = root / "index.html"
html = html_path.read_text()

card = f'''        <article class="oil">
          <div class="oil-img"><img src="data:image/webp;base64,{b64}" alt="Money Tea — loose-leaf money drawing blend in a glass jar with gold label, cup of brewed tea"></div>
          <div class="oil-body">
            <h3>Money Tea</h3><div class="oil-sub">Brew it. Sip it. Let it move.</div>
            <p>A loose-leaf money-drawing blend you work from the inside — no anointing, just a daily cup. Brew it before business, speak what you're calling in over the steam, and sip while you handle your money.</p>
            <p><strong>Use it:</strong> one teaspoon per cup, steep 5 minutes; mornings, before deals, while you do your books.</p>
            <div class="oil-foot"><span class="oil-price">$17.88</span><button class="add-btn" data-name="Money Tea" data-price="17.88" type="button">Add to Bag</button></div>
          </div>
        </article>
'''

anchor = '''            <div class="oil-foot"><span class="oil-price">$17.88</span><button class="add-btn" data-name="Uncrossing Oil" data-price="17.88" type="button">Add to Bag</button></div>
          </div>
        </article>
'''
assert anchor in html, "uncrossing anchor not found"
html = html.replace(anchor, anchor + card, 1)

old_h2 = "<h2>Spiritual oils — $17.88</h2>"
assert old_h2 in html
html = html.replace(old_h2, "<h2>Spiritual oils &amp; Money Tea — $17.88</h2>", 1)

old_note = "External use only. Keep away from eyes. Each bottle is a ½ oz glass bottle with gold cap, made in small batches."
assert old_note in html
html = html.replace(old_note, "Oils: external use only, keep away from eyes — each bottle is a ½ oz glass bottle with gold cap, made in small batches. Money Tea is a loose-leaf blend for brewing.", 1)

html_path.write_text(html)
print("OK, money-tea.webp bytes:", small.stat().st_size)
