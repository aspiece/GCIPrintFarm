from playwright.sync_api import sync_playwright
import http.server,threading,os
from pathlib import Path
from lxml import html
root=Path(__file__).resolve().parent.parent
os.chdir(root)
paths=['index.html','requests.html','Invoice_Generator.html','queue.html','instructor.html','print-farm.html','projects.html','resources.html','training/index.html','training/day1.html','training/day2.html','training/day3.html','training/day4.html','training/day5.html','training/glossary.html']
for name in paths:
 f=root/name; d=html.parse(str(f)); assert not d.xpath('//a[@href="/queue.html"]'), f;assert d.xpath('//a[@href="/Invoice_Generator.html"]'), f
class Handler(http.server.SimpleHTTPRequestHandler):
 def log_message(self,*args): pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),Handler)
threading.Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_address[1]}'
with sync_playwright() as p:
 browser=p.chromium.launch(headless=True,args=['--no-sandbox'])
 for width,height in [(1280,900),(390,844)]:
  page=browser.new_page(viewport={'width':width,'height':height})
  errors=[]
  page.on('pageerror',lambda e:errors.append(str(e)))
  page.route('**/*',lambda route: route.continue_() if route.request.url.startswith(base) else route.abort())
  for path,text in [('requests.html','What happens after you order?'),('Invoice_Generator.html','Sign in with school Google account'),('queue.html','Order & invoice information'),('instructor.html','Order and invoice workflow'),('print-farm.html','Invoices & payments')]:
   page.goto(base+'/'+path)
   assert page.get_by_text(text,exact=True).first.is_visible(), (width,path,text)
   assert page.evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth+1'), (width,path,'overflow')
   if path=='Invoice_Generator.html':
    assert page.locator('#schoolInvoiceLink').count()==1
    assert page.locator('form').count()==0
    assert page.locator('#paymentQR').is_visible()
   if path=='queue.html': assert page.locator('#queue-refresh-btn').count()==0
  assert not errors, errors
  print(f'PASS {width}: order page, retired queue, protected invoice entry, operator guide, mobile layout.')
  page.close()
 browser.close()
server.shutdown()
