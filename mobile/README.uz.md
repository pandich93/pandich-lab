# Pandich Lab iPhone'da

[English](README.md) · [Русский](README.ru.md) · **O'zbekcha**

Telefonda grafik, Panda bilan chat va signallar ko'rinadi. Grafik kompyuter bilan umumiy: chizmalar, indikatorlar (sozlamalari bilan) va simvollar ro'yxati ikkala qurilmada ham bor, istalganidan o'zgartirish mumkin. Hamma hisob-kitobni kompyuter bajaradi, shuning uchun u yoqilgan va Pandich Lab ishlab turgan bo'lishi kerak. Ilova **faqat uy tarmog'ida** ochiladi. Signallar va `/status` Telegram'da istalgan joydan ishlaydi.

## Kompyuterda (bir marta)

1. Pandich Lab → «Sozlamalar» → **iPhone** kartasi → «iPhone'dan kirishni yoqish». Windows tarmoqqa ruxsat so'rasa, **faqat xususiy tarmoqlar**ni belgilab, ruxsat bering.
2. **Windows.** Telefon manzilni ochmasa, iPhone kartasida tayyor buyruq bor. Uni nusxalang, PowerShell'ni **administrator nomidan** oching va bajaring. U 3790-portni faqat xususiy tarmoq uchun ochadi.
   Kompyuter elektrga ulangan paytda uxlab qolmasligi uchun buyruq oxiriga ` -NoSleep` qo'shing. Qoidani o'chirish: ` -Remove`.
   **macOS.** Tizim kiruvchi ulanishlar haqida so'rasa, ruxsat bering.
3. Router sozlamalarida (DHCP reservation) kompyuterga doimiy manzil bering, aks holda manzil o'zgarib, belgi ochilmay qolishi mumkin.

## iPhone'da

1. Kompyuter ulangan Wi-Fi'ga ulaning. Mehmon tarmog'i odatda to'g'ri kelmaydi.
2. iPhone kartasidagi manzilni Safari'da oching, masalan `http://192.168.1.5:3790`.
3. «Share» → «Add to Home Screen» → «Add». Kodni hozircha Safari'da kiritmang.
4. Pandich Lab'ni belgidan oching. Kompyuterda «Kodni ko'rsatish»ni bosing va 6 raqamni kiriting. Kod bir martalik, 10 daqiqa amal qiladi, 5 ta xatodan keyin bekor bo'ladi.

## Telefondagi grafik

- **Qalam** kompyuterdagi barcha asboblarni ochadi: chiziqlar, Fibonachchi, Gann, patternlar, shakllar, pozitsiyalar, hajm profili, VWAP.
- Nuqtalarga tegib yoki barmoqni bir marta yurgizib chizing. Chizmani tanlash uchun unga teging; tanlanganini surish, o'zgartirish va o'chirish mumkin.
- **ƒ** indikator qo'shadi. **Grafikdagi indikator nomi** uning menyusini ochadi: sozlamalar, kod, yashirish, Panda bilan o'zgartirish, tekshiruvlar, olib tashlash.
- **Sozlamalar** grafik ostida ochiladi: parametrlar, ranglar va chiziq qalinligi darhol o'zgaradi, «Bekor qilish» avvalgi holatni qaytaradi.
- **Pine-muharrir** (indikator menyusi → «Kod» yoki ƒ → «Muharrirda o'zingiznikini yozing»): rangli kod, funksiya takliflari, klaviatura ustida belgilar qatori, xato qatoriga o'tish. «Saqlash» kompyuterdagi «Mening skriptlarim»ga yangi fayl qo'shadi, oldingi versiyalar qoladi.
- **⋯** taymfreymlar yonida: boshqa taymfreymlar, grafik turi, narx shkalasi.
- **Uzoq bosish** bar narxlarini va **＋** tugmasini ko'rsatadi: shu narxda alert, chiziq yoki Pandaga savol.
- Chatdagi **＋** grafik surati yoki fotoni biriktiradi.
- Simvol va taymfreym har bir qurilmada alohida.
- Desk, avtoqidiruv, Replay va multi-grafik faqat kompyuterda.

## Xavfsizlik

- Telefon uchun alohida port ishlaydi, u boshidan o'chirilgan va faqat uy tarmog'idagi qurilmalarga javob beradi.
- Routerda 3790-portni tashqariga ochmang.
- Uy tarmog'idagi ulanish shifrlanmagan (`http`), shuning uchun faqat ishonchli tarmoqda yoqing.
