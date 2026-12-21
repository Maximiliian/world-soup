# Атрибуция библиотеки гербов (assets/heraldry)

Библиотека собрана автоматически скриптом `tools/heraldry_fetch.mjs` из файлов Wikimedia Commons.
Лицензия каждого файла проверена через API Commons (шаблоны лицензий в wikitext страницы файла);
URL в колонке «Источник» ведёт на страницу файла, где указаны автор и условия лицензии.

- Файлов в библиотеке: **227** (SVG как есть, без изменений; PNG-превью 256×256 отсутствуют — в окружении сборки нет рендерера SVG).
- Культур: **54**; суммарный вес SVG: **29311 КБ** (28.6 МБ).
- Лицензии: PD — 158, CC0 — 20, CC BY — 11, CC BY-SA — 38.
- Дата скачивания всех файлов: 2026-12-20.

## Как читать лицензии

- **PD** (public domain, включая `PD-self`, `PD-old-100`, `PD-old`, `PD-US`, `PD-user-en`, `PD-Coa-Germany`, `PD-ineligible` и др.) — общественное достояние, атрибуция не обязательна, но указана по внутренней политике.
- **CC0** — отказ от прав (Creative Commons Zero).
- **CC BY** — требуется указание автора и лицензии; файлы используются без изменений.
- **CC BY-SA** — требуется указание автора и лицензии, производные — под той же лицензией. Такие файлы собраны в отдельном разделе «SA-файлы» ниже, хранятся без изменений и не смешиваются с процедурными гербами `src/ui/heraldry.js`.
- Белый список из RESEARCH.md 4.3 расширен только реально встретившимися свободными шаблонами: `PD-self`, `PD-user`, `PD-old-*`, `PD-US*`, `PD-Coa-Germany`, `PD-AustrianGov`, `PD-IrishGov`, `PD-UA-exempt`/`PD-RU-exempt`/др. PD-exempt (официальные символы), `PD-ineligible`, `PD-shape`, `PD-Turkey` и др. PD-шаблоны; `CC0`; `CC BY 3.0/2.5/2.0`; `CC BY-SA 3.0/2.5/4.0/2.0`. Шаблоны NC/ND, GFDL-only, non-free и «Attribution» без версии отклоняются.
- PD-exempt (официальные государственные символы) означает отсутствие авторского права по закону соответствующей страны; отдельные не-копирайтные ограничения на использование официальной символики (Non-copyright restrictions) могут действовать — см. RESEARCH.md 4.4.
- Файлы, у которых в шаблоне лицензии указан только GFDL без CC/PD, в библиотеку не включены.
- «Изменения: нет» — файл сохранён байт-в-байт; переименовано только имя файла (`<культура>/<id>.svg`).

## Не вошедшие в библиотеку файлы (кандидаты из каталога, отклонённые при проверке)

Файлы из `tools/heraldry_catalog.json`, не прошедшие проверку лицензии/размера или отсутствующие на Commons (в игру НЕ попали, только для прозрачности отбора):

- `germanic/reichsadler` — Reichsadler.svg — нет свободного шаблона (coat of arms)
- `italic/two_sicilies` — Coat of arms of the Kingdom of the Two Sicilies.svg — слишком большой (1169 КБ > 488 КБ)
- `italic/roman_republic` — Coat of arms of the Roman Republic (1849).svg — слишком большой (624 КБ > 488 КБ)
- `bantu/zambia` — Coat of arms of Zambia.svg — слишком большой (663 КБ > 488 КБ)
- `paleo/alaska` — Seal of Alaska.svg — слишком большой (589 КБ > 488 КБ)
- `east_asian/china_republic_1913` — Twelve Symbols national emblem of China.svg — слишком большой (552 КБ > 488 КБ)
- `east_asian/china_republic_1928` — Emblems of the Republic of China.svg — слишком большой (565 КБ > 488 КБ)
- `japanese/tokugawa_mitsudomoe` — Mitsudomoe.svg — нет свободного шаблона (gfdl)
- `southeast_asian/cambodia` — Coat of arms of Cambodia.svg — слишком большой (567 КБ > 488 КБ)
- `southeast_asian/myanmar` — Coat of arms of Myanmar.svg — слишком большой (1142 КБ > 488 КБ)
- `southeast_asian/thailand` — Emblem of Thailand.svg — слишком большой (520 КБ > 488 КБ)
- `indian/nepal` — Coat of arms of Nepal.svg — слишком большой (747 КБ > 488 КБ)
- `persian/qajar_lion_sun` — Imperial Emblem of the Qajar Dynasty (Lion and Sun).svg — слишком большой (667 КБ > 488 КБ)
- `mesopotamian/iraq_kingdom` — Coat of arms of the Kingdom of Iraq (1932-1958).svg — файл отсутствует на Commons
- `mesopotamian/kuwait` — Coat of arms of Kuwait.svg — нет свободного шаблона (gfdl)
- `armenian/armenia_1918` — Coat of Arms of the First Republic of Armenia.svg — слишком большой (655 КБ > 488 КБ)
- `caucasian/georgia_dr` — Coat of arms of the Democratic Republic of Georgia.svg — слишком большой (493 КБ > 488 КБ)
- `mesoamerican/costa_rica` — Coat of arms of Costa Rica.svg — PD-шаблон только PD-because (без обоснования): pd-because
- `caribbean/dominican_republic` — Coat of arms of the Dominican Republic.svg — слишком большой (504 КБ > 488 КБ)
- `caribbean/cuba` — Coat of arms of Cuba.svg — слишком большой (793 КБ > 488 КБ)
- `caribbean/jamaica` — Coat of arms of Jamaica.svg — слишком большой (986 КБ > 488 КБ)
- `polynesian/fiji_kingdom` — Coat of arms of the Kingdom of Fiji (1871-1874).svg — слишком большой (523 КБ > 488 КБ)
- `australian/new_zealand` — Coat of arms of New Zealand.svg — слишком большой (643 КБ > 488 КБ)
- `north_american/canada` — Royal Coat of arms of Canada.svg — слишком большой (535 КБ > 488 КБ)
- `west_african/nigeria` — Coat of arms of Nigeria.svg — слишком большой (571 КБ > 488 КБ)
- `arctic/nunavut` — Coat of arms of Nunavut.svg — слишком большой (657 КБ > 488 КБ)
- `amazonian/brazil_empire` — Coat of arms of the Empire of Brazil.svg — слишком большой (23264 КБ > 488 КБ)
- `austronesian/philippines` — Coat of arms of the Philippines.svg — слишком большой (868 КБ > 488 КБ)

PNG-превью 256×256 не создавались: в окружении сборки нет рендерера SVG (rsvg-convert / inkscape / ImageMagick); при необходимости их можно догенерировать позже.

## PD и CC0 — общественное достояние

| Файл в игре | Название герба | Автор / правообладатель | Источник (URL страницы файла) | Лицензия | Дата скачивания | Изменения |
|---|---|---|---|---|---|---|
| heraldry/amazonian/brazil.svg | Федеративная Республика Бразилия | Brazilian Government | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Brazil.svg | PD-BrazilGov | 2026-12-20 | нет |
| heraldry/andean/bolivia.svg | Многонациональное Государство Боливия | см. историю правок файла на Wikimedia Commons | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Bolivia.svg | PD-ineligible | 2026-12-20 | нет |
| heraldry/andean/chile.svg | Республика Чили | {{U/B1mbo | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Chile.svg | PD-Chile | 2026-12-20 | нет |
| heraldry/andean/colombia.svg | Республика Колумбия | см. историю правок файла на Wikimedia Commons | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Colombia.svg | PD-Colombia | 2026-12-20 | нет |
| heraldry/andean/ecuador.svg | Республика Эквадор | Ysangkok and others | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Ecuador.svg | PD-ineligible | 2026-12-20 | нет |
| heraldry/andean/panama.svg | Республика Панама | Milenioscuro | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Panama.svg | PD-ineligible | 2026-12-20 | нет |
| heraldry/andean/peru.svg | Республика Перу | {{own | https://commons.wikimedia.org/wiki/File:Escudo_de_armas_del_Per%C3%BA.svg | PD-ineligible | 2026-12-20 | нет |
| heraldry/antarctic/antarctic_treaty.svg | Эмблема Договора об Антарктике | Alakasam | https://commons.wikimedia.org/wiki/File:Emblem_of_the_Antarctic_Treaty.svg | PD-textlogo | 2026-12-20 | нет |
| heraldry/arabic/hejaz_nejd.svg | Королевство Хиджаз и Неджд | SALEM | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_the_Kingdom_of_Hejaz_and_Nejd.svg | PD-Saudi Arabia | 2026-12-20 | нет |
| heraldry/arabic/syria_1920.svg | Арабское Королевство Сирия | DavidFirst | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_The_Arab_Kingdom_of_Syria.svg | CC0 | 2026-12-20 | нет |
| heraldry/arctic/greenland.svg | Гренландия | Octane | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Greenland.svg | PD-self | 2026-12-20 | нет |
| heraldry/armenian/armenia.svg | Республика Армения | this coat of arms is based on the one created by Alexander Tamanian and Hakob Kojoyan for the Democratic Republic of Armenia, 1918—1922 | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Armenia.svg | PD-AM-exempt | 2026-12-20 | нет |
| heraldry/australian/australia.svg | Австралийский Союз | {{AutVec//qWerk | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Australia.svg | PD-AustraliaGov | 2026-12-20 | нет |
| heraldry/austronesian/brunei.svg | Бруней-Даруссалам | extracted from the flag of Brunei , provided at the Open Clip Art website. | https://commons.wikimedia.org/wiki/File:Emblem_of_Brunei.svg | PD-OpenClipart | 2026-12-20 | нет |
| heraldry/austronesian/malaysia.svg | Малайзия | This vector image includes elements that have been taken or adapted from this file: | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Malaysia.svg | PD-1996 | 2026-12-20 | нет |
| heraldry/balkan/albania.svg | Республика Албания | Government of Albania | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Albania.svg | PD-ineligible | 2026-12-20 | нет |
| heraldry/balkan/albania_republic.svg | Албанская Республика | Vectorized by Kj1595 | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_the_Albanian_Republic%2C_silver_model_(1926%E2%80%931929).svg | PD-Albania-exempt | 2026-12-20 | нет |
| heraldry/balkan/bosnia_sr.svg | Социалистическая Республика Босния и Герцеговина | "The authorship of the final version of the Bosnian-Herzegovinian coat of arms is still an open question, although it can be reasonably assumed that it was created by the | https://commons.wikimedia.org/wiki/File:Coat_of_Arms_of_the_Socialist_Republic_of_Bosnia_and_Herzegovina.svg | PD-BH-exempt | 2026-12-20 | нет |
| heraldry/balkan/macedonia_1944.svg | Демократическая Федеральная Македония | Apiya ( talk ), edited by:-- MacedonianBoy ( talk ) 10:55, 5 April 2011 (UTC) | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Macedonia_(1944%E2%80%931946).svg | PD-Macedonia | 2026-12-20 | нет |
| heraldry/balkan/macedonia_sr.svg | Социалистическая Республика Македония | Đorđe Andrejević-Kun & Antun August Augustinčić (supposed to be the original design authors), Cameltrader (original sVG file) | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Macedonia_(1946%E2%80%932009).svg | PD-Macedonia | 2026-12-20 | нет |
| heraldry/balkan/romania.svg | Румыния | {{U/Alex:D | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Romania.svg | PD-RO-exempt | 2026-12-20 | нет |
| heraldry/balkan/romania_sr.svg | Социалистическая Республика Румыния | Various, see File History below for details. | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Romania_(1965%E2%80%931989).svg | PD-RO-exempt | 2026-12-20 | нет |
| heraldry/balkan/serbia_montenegro.svg | Сербия и Черногория | prof. Bogdan Kršić | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Serbia_and_Montenegro.svg | PD-SCGGov | 2026-12-20 | нет |
| heraldry/balkan/venetian_albania.svg | Венецианская Албания | Samhanin and Kj1595 | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Venetian_Albania_(1701).svg | CC0 | 2026-12-20 | нет |
| heraldry/balkan/yugoslavia_fpr.svg | Федеративная Народная Республика Югославия | см. историю правок файла на Wikimedia Commons | https://commons.wikimedia.org/wiki/File:Emblem_of_Yugoslavia_(1943%E2%80%931963).svg | PD-ineligible | 2026-12-20 | нет |
| heraldry/balkan/yugoslavia_sfr.svg | Социалистическая Федеративная Республика Югославия | Đorđe Andrejević-Kun | https://commons.wikimedia.org/wiki/File:Emblem_of_Yugoslavia_(1963%E2%80%931992).svg | PD-ineligible | 2026-12-20 | нет |
| heraldry/baltic/latvia.svg | Латвийская Республика | Great Brightstar | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Latvia_(2).svg | PD-LV-exempt | 2026-12-20 | нет |
| heraldry/baltic/lithuania.svg | Литовская Республика | Government of Lithuania | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Lithuania.svg | PD-LT-exempt | 2026-12-20 | нет |
| heraldry/bantu/eswatini.svg | Королевство Эсватини | RoyFocker 12 | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Eswatini.svg | PD-self | 2026-12-20 | нет |
| heraldry/bantu/lesotho.svg | Королевство Лесото | Vectorised by user:Fenn-O-maniC | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Lesotho.svg | PD-user | 2026-12-20 | нет |
| heraldry/bantu/mozambique.svg | Республика Мозамбик | Jam123 | https://commons.wikimedia.org/wiki/File:Emblem_of_Mozambique.svg | CC0 | 2026-12-20 | нет |
| heraldry/bantu/rwanda.svg | Республика Руанда | FischX and Zscout370 | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Rwanda.svg | PD-Rwanda | 2026-12-20 | нет |
| heraldry/bantu/zanzibar.svg | Султанат Занзибар | Revolutionary Government of Zanzibar, vectored by Hlticgh | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Zanzibar.svg | PD-Tanzania | 2026-12-20 | нет |
| heraldry/bantu/zimbabwe.svg | Республика Зимбабве | FischX , Meul | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Zimbabwe.svg | PD-Zimbabwe | 2026-12-20 | нет |
| heraldry/berber/algeria.svg | Алжир | Takiva & Sertlybaw | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Algeria.svg | PD-ineligible | 2026-12-20 | нет |
| heraldry/berber/algeria_french.svg | Французский Алжир | User:Escondites By: Escondites en-wiki | https://commons.wikimedia.org/wiki/File:Coat_of_arms_Algeria_(1830-1962).svg | PD-self | 2026-12-20 | нет |
| heraldry/berber/algeria_regency.svg | Регентство Алжир | Nourerrahmane based on Musa Al-Andalusi (1630) (modifications by TheAlgerine-Borek ) | https://commons.wikimedia.org/wiki/File:Lesser_coat_of_arms_of_the_Regency_of_Algiers.svg | PD-old-70 | 2026-12-20 | нет |
| heraldry/berber/libya_arab.svg | Ливийская Арабская Республика | Tonyjeff , based on national symbol, with the help of User:Omar86 , User:Kafka1 and User:AnonMoos ; further modifications by User:AnonMoos | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Libya_(1969%E2%80%931972).svg | PD-self | 2026-12-20 | нет |
| heraldry/berber/morocco.svg | Королевство Марокко | Government of Morocco | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Morocco.svg | PD-Morocco-exempt | 2026-12-20 | нет |
| heraldry/berber/tunis_beylik.svg | Бейлик Тунис | Samhanin | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_the_Beylik_of_Tunis.svg | PD-old | 2026-12-20 | нет |
| heraldry/berber/tunisia_1620.svg | Тунис (1620) | Rayan54 | https://commons.wikimedia.org/wiki/File:Arms_of_Tunisia_(1620).svg | PD-old | 2026-12-20 | нет |
| heraldry/berber/tunisia_kingdom.svg | Королевство Тунис | Samhanin | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_the_Kingdom_of_Tunisia.svg | PD-old | 2026-12-20 | нет |
| heraldry/british_isles/ireland.svg | Королевство Ирландия | Setanta Saki | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Ireland.svg | PD-IrishGov | 2026-12-20 | нет |
| heraldry/british_isles/scotland.svg | Королевство Шотландия | автор не указан (Wikimedia Commons) | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Scotland.svg | PD-self | 2026-12-20 | нет |
| heraldry/british_isles/wales.svg | Княжество Уэльс | Barryob | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Wales.svg | PD-self | 2026-12-20 | нет |
| heraldry/caribbean/dominican_1860.svg | Доминиканская Республика (1860) | Samhanin | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_the_Dominican_Republic_(1860).svg | PD-ineligible | 2026-12-20 | нет |
| heraldry/caribbean/haiti.svg | Республика Гаити | Lokal_Profil and Myriam Thyes | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Haiti.svg | PD-user-w | 2026-12-20 | нет |
| heraldry/caribbean/haiti_1964.svg | Гаити (1964–1986) | Coat of arms of Haiti.svg by FXXX derivative work: Thommy | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Haiti_(1964%E2%80%931986).svg | PD-retouched-user | 2026-12-20 | нет |
| heraldry/caribbean/haiti_kingdom.svg | Королевство Гаити | Samhanin | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Haiti_(1814%E2%80%931820).svg | CC0 | 2026-12-20 | нет |
| heraldry/caucasian/azerbaijan.svg | Азербайджанская Республика | Original: BetacommandBot Vector: Zscout370 | https://commons.wikimedia.org/wiki/File:Emblem_of_Azerbaijan.svg | PD-AZ-exempt | 2026-12-20 | нет |
| heraldry/caucasian/georgia.svg | Грузия | Mamuka Gongadze; SVG creator Vakhtang Jokhadze from F l a n k e r 's Image:Coat of arms of Georgia.svg | https://commons.wikimedia.org/wiki/File:Greater_coat_of_arms_of_Georgia.svg | PD-GE-exempt | 2026-12-20 | нет |
| heraldry/central_african/burundi.svg | Республика Бурунди | Tonyjeff , based on national symbol. | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Burundi.svg | PD-self | 2026-12-20 | нет |
| heraldry/central_african/zaire.svg | Республика Заир | Tadpole9 , Д.Ильин | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Zaire_(1971%E2%80%931997).svg | PD-Democratic Republic of the Congo | 2026-12-20 | нет |
| heraldry/east_african/ethiopia.svg | Федеративная Демократическая Республика Эфиопия | IvY88 | https://commons.wikimedia.org/wiki/File:Emblem_of_Ethiopia.svg | PD-shape | 2026-12-20 | нет |
| heraldry/east_african/ethiopia_empire.svg | Лев Иуды — эмблема Эфиопской империи | R-41 | https://commons.wikimedia.org/wiki/File:Lion_of_Judah_emblem_of_the_Ethiopian_Empire.svg | PD-ineligible | 2026-12-20 | нет |
| heraldry/east_african/ethiopia_pdrep.svg | Народно-Демократическая Республика Эфиопия | TheSign 1998 | https://commons.wikimedia.org/wiki/File:Emblem_of_the_People's_Democratic_Republic_of_Ethiopia.svg | PD-Ethiopia | 2026-12-20 | нет |
| heraldry/east_african/ethiopia_transitional.svg | Переходное правительство Эфиопии | Samhanin | https://commons.wikimedia.org/wiki/File:Emblem_of_Transitional_Government_of_Ethiopia.svg | CC0 | 2026-12-20 | нет |
| heraldry/east_asian/manchukuo.svg | Маньчжоу-го | Gunter Küchler | https://commons.wikimedia.org/wiki/File:Manchukuo_Coat_Of_Arms.svg | PD-self | 2026-12-20 | нет |
| heraldry/east_asian/prc.svg | Китайская Народная Республика | 澳门特别行政区立法会 / Assembleia Legislativa da Região Administrativa Especial de Macau / Legislative Assembly of the Macau Special Administrative Region | https://commons.wikimedia.org/wiki/File:National_Emblem_of_the_People's_Republic_of_China.svg | PD-PRC-exempt | 2026-12-20 | нет |
| heraldry/egyptian/egypt.svg | Арабская Республика Египет | {{U/Tonyjeff | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Egypt.svg | PD-self | 2026-12-20 | нет |
| heraldry/finnic/estonia.svg | Эстонская Республика | Riigikantselei | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Estonia.svg | PD-EE-exempt | 2026-12-20 | нет |
| heraldry/finnic/finland.svg | Финляндская Республика | Original 1978 depiction by Olof Erikson, vectorised by {{U/Vzb83~commonswiki/Vzb83 | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Finland.svg | PD-user | 2026-12-20 | нет |
| heraldry/finnic/finland_1918.svg | Королевство Финляндия | Fenn-O-maniC | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Finland_1918.svg | PD-Kansallisarkisto | 2026-12-20 | нет |
| heraldry/finnic/finland_grand_duchy.svg | Великое княжество Финляндское | {{U/Лобачев Владимир | https://commons.wikimedia.org/wiki/File:Coats_of_arms_of_the_Grand_Duchy_of_Finland.svg | CC0 | 2026-12-20 | нет |
| heraldry/gallic/bretagne.svg | Герцогство Бретань | {{U/Brieg | https://commons.wikimedia.org/wiki/File:Armoiries_Bretagne_-_Arms_of_Brittany.svg | PD-self | 2026-12-20 | нет |
| heraldry/gallic/france_republic.svg | Французская Республика | Hans-Ulrich Herzog | https://commons.wikimedia.org/wiki/File:Arms_of_the_French_Republic.svg | PD-old | 2026-12-20 | нет |
| heraldry/germanic/austria.svg | Австрийская Республика | David Liuzzo (Originalbeschreibung: „Bundesadler der Republik Österreich, Staatswappen in der heraldischen Ausgestaltung.“ / Original Description: “Coat of arms of Austri | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Austria.svg | PD-AustrianGov | 2026-12-20 | нет |
| heraldry/germanic/baden.svg | Великое герцогство Баден | автор не указан (Wikimedia Commons) | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Baden.svg | PD-Coa-Germany | 2026-12-20 | нет |
| heraldry/germanic/bavaria.svg | Королевство Бавария | Freistaat Bayern | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Bavaria.svg | PD-Coa-Germany | 2026-12-20 | нет |
| heraldry/germanic/germany.svg | Федеративная Республика Германия | Karl-Tobias Schwab | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Germany.svg | PD-Coa-Germany | 2026-12-20 | нет |
| heraldry/germanic/hesse.svg | Великое герцогство Гессен | * Wappenentwurf: Gerhard Matzat (1921–1994) | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Hesse.svg | PD-Coa-Germany | 2026-12-20 | нет |
| heraldry/germanic/saxony.svg | Королевство Саксония | Freistaat {{W/Sachsen//de | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Saxony.svg | PD-Coa-Germany | 2026-12-20 | нет |
| heraldry/germanic/swabian_league.svg | Швабский союз | OwenBlacker | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_the_Swabian_League.svg | PD-self | 2026-12-20 | нет |
| heraldry/germanic/switzerland.svg | Швейцарская Конфедерация | Redo by User:-xfi- Credits: E Pluribus Anthony Reisio Wiki-vr Zscout370 | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Switzerland.svg | PD-Coa-Switzerland | 2026-12-20 | нет |
| heraldry/germanic/teutonic.svg | Тевтонский орден | Original: Unknown Vector: Alexander the Drake | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_the_Teutonic_Order.svg | PD-self | 2026-12-20 | нет |
| heraldry/hellenic/greece.svg | Греческая Республика | File:Coat of Arms of Greece (Ministries).svg : Tonyjeff , based on national symbol / derivative work: Philly boy92 | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Greece.svg | PD-self | 2026-12-20 | нет |
| heraldry/horn_african/eritrea.svg | Государство Эритрея | SanchoPanzaXXI | https://commons.wikimedia.org/wiki/File:Emblem_of_Eritrea_(or_argent_azur).svg | PD-Eritrea | 2026-12-20 | нет |
| heraldry/horn_african/hobyo.svg | Султанат Хобьо | Samhanin | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Hobyo.svg | CC0 | 2026-12-20 | нет |
| heraldry/horn_african/maakhir.svg | Султанат Маахир | Thommy | https://commons.wikimedia.org/wiki/File:Coat_of_Arms_of_Maakhir.svg | PD-Somalia | 2026-12-20 | нет |
| heraldry/horn_african/somalia.svg | Федеративная Республика Сомали | Thommy | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Somalia.svg | PD-Somalia | 2026-12-20 | нет |
| heraldry/hungarian/hungary_1918.svg | Венгерская Народная Республика | Thommy | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Hungary_(1918-1919).svg | PD-Hungary | 2026-12-20 | нет |
| heraldry/hungarian/transylvania.svg | Княжество Трансильвания | Alex:D | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Transylvania.svg | PD-RO-exempt | 2026-12-20 | нет |
| heraldry/iberian/aragon.svg | Королевство Арагон | Guntars Strazdins | https://commons.wikimedia.org/wiki/File:Aragon_Coat_of_Arms.svg | PD-self | 2026-12-20 | нет |
| heraldry/iberian/castile_leon.svg | Корона Кастилии и Леона | {{es/1=Heralder, con elementos de Rastrojo. | https://commons.wikimedia.org/wiki/File:Escudo_de_Castilla_y_Le%C3%B3n_-_Versi%C3%B3n_her%C3%A1ldica_oficial.svg | PD-SpanishGov | 2026-12-20 | нет |
| heraldry/iberian/portugal.svg | Королевство Португалия | Tonyjeff , based on national symbol | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Portugal.svg | PD-self | 2026-12-20 | нет |
| heraldry/iberian/spain.svg | Королевство Испания | Coat extracted from the flag contributed to Sodipodi's Clipart Gallery by Pedro A. Gracia Fajardo. Modified by byj to separate central coat of arms. Modified by ManuelGR | https://commons.wikimedia.org/wiki/File:Escudo_de_Espa%C3%B1a.svg | PD-OpenClipart | 2026-12-20 | нет |
| heraldry/indian/afghanistan.svg | Исламская Республика Афганистан | Original author was Andrew Duhan. Later edits done by Denelson83 , Bastique and many others. | https://commons.wikimedia.org/wiki/File:Emblem_of_Afghanistan_(2004%E2%80%932013).svg | PD-OpenClipart | 2026-12-20 | нет |
| heraldry/indian/bangladesh.svg | Народная Республика Бангладеш | Mojo.bangladesh | https://commons.wikimedia.org/wiki/File:National_Emblem_of_Bangladesh.svg | CC0 | 2026-12-20 | нет |
| heraldry/indian/ceylon.svg | Доминион Цейлон | derivative work: MissMJ Coat_of_arms_Ceylon_dominion.jpg : The original uploader was Nitraven at English Wikipedia . Emblem of Sri Lanka.svg : by Tonyjeff | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Ceylon_(1952%E2%80%931972).svg | PD-self | 2026-12-20 | нет |
| heraldry/indian/hyderabad.svg | Княжество Хайдарабад | Viiticus | https://commons.wikimedia.org/wiki/File:State_emblem_of_Hyderabad.svg | PD-India | 2026-12-20 | нет |
| heraldry/indian/india.svg | Республика Индия | Government of India | https://commons.wikimedia.org/wiki/File:Emblem_of_India.svg | PD-India | 2026-12-20 | нет |
| heraldry/indian/maratha_empire.svg | Печать Шиваджи (маратхское государство) | Ayunipear | https://commons.wikimedia.org/wiki/File:Seal_of_the_Maratha_Empire_(Shivaji).svg | CC0 | 2026-12-20 | нет |
| heraldry/indian/sri_lanka.svg | Демократическая Социалистическая Республика Шри-Ланка | Tonyjeff , based on national symbol. | https://commons.wikimedia.org/wiki/File:Emblem_of_Sri_Lanka.svg | PD-self | 2026-12-20 | нет |
| heraldry/italic/italy_kingdom.svg | Королевство Италия | F l a n k e r | https://commons.wikimedia.org/wiki/File:Lesser_coat_of_arms_of_the_Kingdom_of_Italy_(1890).svg | PD-self | 2026-12-20 | нет |
| heraldry/italic/malta_order.svg | Мальтийский орден | Tonyjeff , based on national symbol. | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Malta.svg | PD-self | 2026-12-20 | нет |
| heraldry/italic/papal_states.svg | Папская область | F l a n k e r | https://commons.wikimedia.org/wiki/File:Coat_of_arms_Holy_See.svg | PD-self | 2026-12-20 | нет |
| heraldry/italic/san_marino.svg | Республика Сан-Марино | {{U/Lokal_Profil | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_San_Marino.svg | PD-SanMarino | 2026-12-20 | нет |
| heraldry/italic/savoy.svg | Герцогство Савойя | F l a n k e r | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_the_House_of_Savoy.svg | PD-user | 2026-12-20 | нет |
| heraldry/italic/vatican.svg | Государство-город Ватикан | Cronholm144 created this image using a file by User:Hautala - File:Emblem of the Holy See (6).svg , who had created his file using PD art from Open Clip Art Library and u | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Vatican_City_(2001%E2%80%932023).svg | PD-old | 2026-12-20 | нет |
| heraldry/japanese/gosichigiri.svg | Госитигиримон (киримон правительства Японии) | Cabinet Public Affairs Office, Cabinet Secretariat | https://commons.wikimedia.org/wiki/File:Emblem_of_the_Government_of_Japan_(yellow).svg | PD-Japan-exempt | 2026-12-20 | нет |
| heraldry/japanese/imperial_seal.svg | Императорская печать Японии (хризантема) | Philip Nilsson | https://commons.wikimedia.org/wiki/File:Imperial_Seal_of_Japan.svg | PD-Japan-exempt | 2026-12-20 | нет |
| heraldry/khoisan/botswana.svg | Республика Ботсвана | Sodacan | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Botswana.svg | PD-Botswana | 2026-12-20 | нет |
| heraldry/khoisan/namibia.svg | Республика Намибия | Johnson-Dangerfield,Donald | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Namibia.svg | PD-self | 2026-12-20 | нет |
| heraldry/korean/korea_empire_seal.svg | Императорская печать Корейской империи | Fred the Oyster , Shandris | https://commons.wikimedia.org/wiki/File:Plum_blossoms_design_01.svg | PD-ineligible | 2026-12-20 | нет |
| heraldry/korean/korea_north_1948.svg | Корейская Народно-Демократическая Республика | Original: Vector-Images.com Converted from EPS to SVG by: Oren neu dag | https://commons.wikimedia.org/wiki/File:Emblem_of_North_Korea_(1948%E2%80%931993).svg | PD-1996 | 2026-12-20 | нет |
| heraldry/korean/korea_provisional.svg | Временное правительство Республики Корея | Samhanin Historical author: Provisional Government of the Republic of Korea (대한민국 임시정부) | https://commons.wikimedia.org/wiki/File:Emblem_of_the_Provisional_Government_of_the_Republic_of_Korea.svg | PD-South Korea | 2026-12-20 | нет |
| heraldry/korean/korea_south.svg | Республика Корея | Government of the Republic of Korea | https://commons.wikimedia.org/wiki/File:Emblem_of_South_Korea.svg | PD-South Korea-exempt | 2026-12-20 | нет |
| heraldry/levantine/tripoli.svg | Графство Триполи | ZuppaDiCarlo | https://commons.wikimedia.org/wiki/File:Stemma_della_Contea_di_Tripoli.svg | PD-shapes | 2026-12-20 | нет |
| heraldry/madagascan/madagascar.svg | Печать Мадагаскара (1993–1998) | Thommy | https://commons.wikimedia.org/wiki/File:Seal_of_Madagascar_(1993-1998).svg | CC0 | 2026-12-20 | нет |
| heraldry/madagascan/madagascar_1998.svg | Республика Мадагаскар (1998–2011) | CrabeXBug | https://commons.wikimedia.org/wiki/File:Seal_of_Madagascar_(1998-2011).svg | PD-self | 2026-12-20 | нет |
| heraldry/madagascan/madagascar_gp.svg | Генерал-губернаторство Мадагаскар | Samhanin | https://commons.wikimedia.org/wiki/File:Seal_of_the_Government-General_of_Madagascar_(1942).svg | CC0 | 2026-12-20 | нет |
| heraldry/mesoamerican/el_salvador.svg | Сальвадор | см. историю правок файла на Wikimedia Commons | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_El_Salvador.svg | PD-xrmap | 2026-12-20 | нет |
| heraldry/mesoamerican/guatemala.svg | Гватемала | User:K21edgo | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Guatemala.svg | PD-Guatemala-exempt | 2026-12-20 | нет |
| heraldry/mesoamerican/honduras.svg | Гондурас | Kes47 | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Honduras.svg | PD-self | 2026-12-20 | нет |
| heraldry/mesoamerican/mexico.svg | Мексиканские Соединённые Штаты | Omar Alejandro Covarrubias Neri based on the arms by Francisco Eppens Helguera (1968) and Juan Manuel Gabino Villascán. | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Mexico.svg | PD-Coa-Mexico | 2026-12-20 | нет |
| heraldry/mesoamerican/mexico_1916.svg | Мексика (1916–1934) | см. историю правок файла на Wikimedia Commons | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Mexico_(1916%E2%80%931934).svg | PD-Coa-Mexico | 2026-12-20 | нет |
| heraldry/mesopotamian/iraq.svg | Республика Ирак | Tonyjeff , Omar86 , Kafka1 and AnonMoos ; AnonMoos , Militaryace | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Iraq.svg | PD-self | 2026-12-20 | нет |
| heraldry/mesopotamian/iraq_1959.svg | Республика Ирак (1959–1965) | AnonMoos | https://commons.wikimedia.org/wiki/File:Emblem_of_Iraq_(1959-1965).svg | PD-self | 2026-12-20 | нет |
| heraldry/mongolic/soyombo_head.svg | Соёмбо (Монголия) | Tasnu Arakun | https://commons.wikimedia.org/wiki/File:Soyombo_symbol_dark.svg | PD-self | 2026-12-20 | нет |
| heraldry/mongolic/soyombo_red.svg | Соёмбо (Монгольская Народная Республика) | File:Flag of Mongolia.svg : SKopp derivative work Mboro | https://commons.wikimedia.org/wiki/File:Soyombo_red.svg | PD-self | 2026-12-20 | нет |
| heraldry/mongolic/soyombo_yellow.svg | Соёмбо (Монгольская империя) | Flag of Mongolia SKopp / derivative work Mboro | https://commons.wikimedia.org/wiki/File:Soyombo_yellow.svg | PD-self | 2026-12-20 | нет |
| heraldry/north_american/canada_1921.svg | Герб Канады (1921–1957) | Arms of Canada (shield).svg : The original uploader was Mercifull at English Wikipedia . Later versions were uploaded by Zscout370 at en.wikipedia . derivative work: Soda | https://commons.wikimedia.org/wiki/File:Arms_of_Canada_(1921%E2%80%931957)_(crowned).svg | PD-user-w | 2026-12-20 | нет |
| heraldry/north_american/canada_shield.svg | Канада (щит) | {{user at project/Mercifull/wikipedia/en | https://commons.wikimedia.org/wiki/File:Arms_of_Canada_(shield).svg | PD-user-en | 2026-12-20 | нет |
| heraldry/nubian/south_sudan.svg | Республика Южный Судан | Unknown author Unknown author | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_South_Sudan.svg | PD-Sudan | 2026-12-20 | нет |
| heraldry/nubian/sudan.svg | Республика Судан | Thommy | https://commons.wikimedia.org/wiki/File:Emblem_of_Sudan.svg | PD-Sudan-exempt | 2026-12-20 | нет |
| heraldry/nubian/sudan_1956.svg | Республика Судан (1956–1970) | AnonMoos (SVG file) | https://commons.wikimedia.org/wiki/File:Emblem_of_Sudan_(1956%E2%80%931970).svg | PD-self | 2026-12-20 | нет |
| heraldry/nubian/sudan_1970.svg | Демократическая Республика Судан | Thommy | https://commons.wikimedia.org/wiki/File:Emblem_of_Sudan_(1970%E2%80%931985).svg | PD-Sudan-exempt | 2026-12-20 | нет |
| heraldry/paleo/yukon.svg | Территория Юкон | Original uploader was Zscout370 at en.wikipedia | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Yukon.svg | PD-OpenClipart | 2026-12-20 | нет |
| heraldry/papuan/new_guinea_dutch.svg | Нидерландская Новая Гвинея | Samhanin | https://commons.wikimedia.org/wiki/File:Netherlands_New_Guinea_coa_1961.svg | CC0 | 2026-12-20 | нет |
| heraldry/papuan/papua_new_guinea.svg | Независимое Государство Папуа — Новая Гвинея | Unknown author Unknown author | https://commons.wikimedia.org/wiki/File:Emblem_of_Papua_New_Guinea.svg | PD-ineligible | 2026-12-20 | нет |
| heraldry/patagonian/argentina.svg | Аргентинская Республика | Dexxter , based on the official National Symbol and on the before work by Tonyjeff . The sun was extracted from File:Sol de Mayo-Bandera de Argentina.svg , created by the | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Argentina.svg | PD-self | 2026-12-20 | нет |
| heraldry/patagonian/paraguay.svg | Республика Парагвай | Original: User:Ysangkok | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Paraguay.svg | PD-ineligible | 2026-12-20 | нет |
| heraldry/patagonian/uruguay.svg | Восточная Республика Уругвай | Unknown (original 1829 emblem) User:Tatoute (SVG file) | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Uruguay.svg | PD-self | 2026-12-20 | нет |
| heraldry/persian/iran_stylized.svg | Лев и Солнце (стилизованная эмблема 1970-х) | Original emblem: Government of Iran (1970s) Vectorization and manual modifications by Shfarshid | https://commons.wikimedia.org/wiki/File:Official_Lion_and_Sun_emblem_of_Iran_stylized_1970s_color.svg | PD-user | 2026-12-20 | нет |
| heraldry/persian/lion_sun.svg | Лев и Солнце — эмблема Персии | Sodacan (original creator) Jooja and ConflictFan have made tweaks after the original upload. | https://commons.wikimedia.org/wiki/File:Lion_and_Sun.svg | PD-self | 2026-12-20 | нет |
| heraldry/persian/lion_sun_crowned.svg | Лев и Солнце в венке | Maltsagra | https://commons.wikimedia.org/wiki/File:Lion_and_Sun_(crowned_wreath).svg | CC0 | 2026-12-20 | нет |
| heraldry/polynesian/hawaii.svg | Гавайское королевство | This vector image includes elements that have been taken or adapted from this file: | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Hawaii.svg | PD-US-no notice | 2026-12-20 | нет |
| heraldry/polynesian/tonga.svg | Королевство Тонга | Original design attributed to Reverend Shirley Baker (1836 - 1903). SVG by Tauʻolunga | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Tonga.svg | PD-Tonga | 2026-12-20 | нет |
| heraldry/scandinavian/iceland.svg | Исландия | Rkt2312 | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Iceland.svg | PD-self | 2026-12-20 | нет |
| heraldry/scandinavian/norway.svg | Королевство Норвегия | Emblazonment by Sverre Morken (1992), redrawn by Jonas Madsen Rogne (2023) on behalf of the Norwegian Government Design Programme. | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Norway.svg | PD-self | 2026-12-20 | нет |
| heraldry/siberian/buryatia.svg | Республика Бурятия | автор не указан (Wikimedia Commons) | https://commons.wikimedia.org/wiki/File:Coat_of_Arms_of_Buryatia.svg | PD-RU-exempt | 2026-12-20 | нет |
| heraldry/siberian/tuva_1921.svg | Печать Народной Республики Танну-Тува | TheSign 1998 Extracted and modified by Infrish 2 | https://commons.wikimedia.org/wiki/File:De_facto_emblem_of_Tuva_(1921-1926).svg | PD-RU-exempt | 2026-12-20 | нет |
| heraldry/siberian/tuva_1930.svg | Герб Тувинской Народной Республики (1930) | Unknown author Unknown author | https://commons.wikimedia.org/wiki/File:Emblem_of_the_Tuvan_People's_Republic_(1930).svg | PD-RU-exempt | 2026-12-20 | нет |
| heraldry/slavic/belarus.svg | Республика Беларусь | {{U/MesserWoland | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Belarus.svg | PD-BY-exempt | 2026-12-20 | нет |
| heraldry/slavic/czech.svg | Чешская Республика | Jiří Louda (conversion to SVG by {{U/Tlusťa | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_the_Czech_Republic.svg | PD-CzechGov | 2026-12-20 | нет |
| heraldry/slavic/lithuania_grand_duchy.svg | Великое княжество Литовское | Samhanin | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_the_Grand_Duchy_of_Lithuania.svg | CC0 | 2026-12-20 | нет |
| heraldry/slavic/montenegro.svg | Черногория | Radoslav Rotković | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Montenegro.svg | PD-MNEGov | 2026-12-20 | нет |
| heraldry/slavic/poland_lithuania.svg | Речь Посполитая | автор не указан (Wikimedia Commons) | https://commons.wikimedia.org/wiki/File:COA_of_Polish-Lithuanian_Commonwealth.svg | PD-self | 2026-12-20 | нет |
| heraldry/slavic/russia_federation.svg | Российская Федерация | {{Creator/wikidata=Q4479179 | https://commons.wikimedia.org/wiki/File:Coat_of_Arms_of_the_Russian_Federation.svg | PD-RU-exempt | 2026-12-20 | нет |
| heraldry/slavic/russian_sfsr.svg | Российская Советская Федеративная Социалистическая Республика | Pianist | https://commons.wikimedia.org/wiki/File:Emblem_of_the_Russian_Soviet_Federative_Socialist_Republic_(1978%E2%80%931991)%2C_Emblem_of_the_Russian_Federation_(1991%E2%80%931992).svg | PD-RU-exempt | 2026-12-20 | нет |
| heraldry/slavic/serbia.svg | Республика Сербия | upload: User:Madden | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Serbia_small.svg | PD-SerbiaGov | 2026-12-20 | нет |
| heraldry/slavic/serbia_1718.svg | Королевство Сербия | Samhanin | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Kingdom_of_Serbia_(1718%E2%80%9339).svg | CC0 | 2026-12-20 | нет |
| heraldry/slavic/serbia_nemanjic.svg | Королевство Сербия (Неманичи) | RunnerTrees | https://commons.wikimedia.org/wiki/File:Middle_Ages_Medieval_Kingdom_of_Serbia_Nemanjic_Coat_of_Arms.svg | CC0 | 2026-12-20 | нет |
| heraldry/slavic/slovakia.svg | Словацкая Республика | Tlusťa | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Slovakia.svg | PD-SlovakGov | 2026-12-20 | нет |
| heraldry/slavic/ukraine.svg | Украина | Alex Khristov Design: Vasyl Krychevsky (1873–1952) | https://commons.wikimedia.org/wiki/File:Lesser_Coat_of_Arms_of_Ukraine.svg | PD-UA-exempt | 2026-12-20 | нет |
| heraldry/slavic/ukrainian_ssr.svg | Украинская Советская Социалистическая Республика | Unknown Unknown , | https://commons.wikimedia.org/wiki/File:Emblem_of_the_Ukrainian_Soviet_Socialist_Republic_(1949%E2%80%931991)%2C_Emblem_of_Ukraine_(1991%E2%80%931992).svg | PD-UA-exempt | 2026-12-20 | нет |
| heraldry/slavic/ussr.svg | Союз Советских Социалистических Республик | C records | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_the_Soviet_Union_(1956%E2%80%931991).svg | PD-RU-exempt | 2026-12-20 | нет |
| heraldry/southeast_asian/laos.svg | Лаосская Народно-Демократическая Республика | DTR | https://commons.wikimedia.org/wiki/File:Emblem_of_Laos_(1991-2025).svg | PD-user | 2026-12-20 | нет |
| heraldry/southeast_asian/south_vietnam.svg | Республика Вьетнам (Южный Вьетнам) | Sodacan | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_the_Republic_of_Vietnam_(1967%E2%80%931975).svg | PD-South VietnamGov | 2026-12-20 | нет |
| heraldry/southeast_asian/vietnam.svg | Социалистическая Республика Вьетнам | Bùi Trang Chước | https://commons.wikimedia.org/wiki/File:Emblem_of_Vietnam.svg | PD-VietnamGov | 2026-12-20 | нет |
| heraldry/steppe/crimean_khanate.svg | Крымское ханство | {{AutVec/u/Doc Taxon | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Crimean_Khanate.svg | PD-UA-exempt | 2026-12-20 | нет |
| heraldry/steppe/kazakh_ssr.svg | Казахская Советская Социалистическая Республика | Jam123 | https://commons.wikimedia.org/wiki/File:Emblem_of_the_Kazakh_Soviet_Socialist_Republic_(1978%E2%80%931991)%2C_Emblem_of_Kazakhstan_(1991%E2%80%931992).svg | PD-KZ-exempt | 2026-12-20 | нет |
| heraldry/turkic/argyns_tamga.svg | Тамга рода Аргын (Казахское ханство) | Devlet Geray | https://commons.wikimedia.org/wiki/File:Tamga_of_Argyns.svg | CC0 | 2026-12-20 | нет |
| heraldry/turkic/ashina_tamga.svg | Тамга рода Ашина (Тюркский каганат) | Sebirkhan | https://commons.wikimedia.org/wiki/File:Ashina_Tribe_Tamga.svg | CC0 | 2026-12-20 | нет |
| heraldry/turkic/giray_tamga.svg | Тамга Гиреев (Крымское ханство) | Devlet Geray | https://commons.wikimedia.org/wiki/File:Giray_tamga_grayscale.svg | PD-simple | 2026-12-20 | нет |
| heraldry/turkic/girays_golden.svg | Золотая тамга Гиреев (Крымское ханство) | Devlet Geray | https://commons.wikimedia.org/wiki/File:Tamga_of_the_Girays_(golden).svg | CC0 | 2026-12-20 | нет |
| heraldry/turkic/kazakhstan.svg | Республика Казахстан | Bingread | https://commons.wikimedia.org/wiki/File:Emblem_of_Kazakhstan_(1992-2014).svg | PD-user | 2026-12-20 | нет |
| heraldry/turkic/mengu_timur_tamga.svg | Тамга хана Менгу-Тимура (Золотая Орда) | Андрей Перцев | https://commons.wikimedia.org/wiki/File:Tamga_Mengu-Timur.svg | CC0 | 2026-12-20 | нет |
| heraldry/turkic/tatarstan.svg | Республика Татарстан | I. Zagitov, N. Khanzafarov, E. Saginov, R. Fakhrutdinov | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Tatarstan.svg | PD-RU-exempt | 2026-12-20 | нет |
| heraldry/turkic/tuva.svg | Республика Тыва | Mysid | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Tuva.svg | PD-RU-exempt | 2026-12-20 | нет |
| heraldry/uralic/komi.svg | Республика Коми | A. Neverov | https://commons.wikimedia.org/wiki/File:Coat_of_Arms_of_the_Komi_Republic.svg | PD-RU-exempt | 2026-12-20 | нет |
| heraldry/uralic/mordovia.svg | Республика Мордовия | Nikolai Chikrinyov | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Mordovia.svg | PD-RU-exempt | 2026-12-20 | нет |
| heraldry/uralic/udmurtia.svg | Удмуртская Республика | Ю.Н.Лобанов | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Udmurtia.svg | PD-RU-exempt | 2026-12-20 | нет |
| heraldry/west_african/cameroon.svg | Республика Камерун | Original: Unknown author Vector: Connormah | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Cameroon.svg | PD-Cameroon | 2026-12-20 | нет |
| heraldry/west_african/ghana.svg | Республика Гана | Sodacan | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Ghana.svg | PD-GHAGov | 2026-12-20 | нет |
| heraldry/west_african/ghana_seal.svg | Государственная печать Ганы | автор не указан (Wikimedia Commons) | https://commons.wikimedia.org/wiki/File:Seal_of_Ghana.svg | PD-GHAGov | 2026-12-20 | нет |
| heraldry/west_african/liberia.svg | Республика Либерия | FXXX | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Liberia.svg | PD-self | 2026-12-20 | нет |
| heraldry/west_african/mali.svg | Республика Мали | Unknown Unknown , vectorized by Perhelion | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Mali.svg | PD-Mali | 2026-12-20 | нет |

## CC BY — с указанием автора

| Файл в игре | Название герба | Автор / правообладатель | Источник (URL страницы файла) | Лицензия | Дата скачивания | Изменения |
|---|---|---|---|---|---|---|
| heraldry/anatolian/samos.svg | Княжество Самос | Samhanin | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Principality_of_Samos.svg | CC BY 3.0 | 2026-12-20 | нет |
| heraldry/arabic/hejaz.svg | Королевство Хиджаз | Samhanin | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Kingdom_of_Hejaz.svg | CC BY 3.0 | 2026-12-20 | нет |
| heraldry/bantu/burundi_kingdom.svg | Королевство Бурунди | Samhanin | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_the_Kingdom_of_Burundi.svg | CC BY 3.0 | 2026-12-20 | нет |
| heraldry/central_african/german_east_africa_co.svg | Германская Восточная Африка (Ост-Африканская компания) | Felipe Fidelis Tobias | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_the_German_East_Africa_Company.svg | CC BY 4.0 | 2026-12-20 | нет |
| heraldry/central_african/ruanda_urundi.svg | Бельгийское Конго и Руанда-Урунди | Samhanin | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_the_Belgian_Congo_and_Ruanda-Urundi.svg | CC BY 4.0 | 2026-12-20 | нет |
| heraldry/egyptian/egypt_eyalet.svg | Египетский эялет | Samhanin | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_the_W%C4%81li_of_Egypt.svg | CC BY 3.0 | 2026-12-20 | нет |
| heraldry/egyptian/egypt_khedivate.svg | Хедиват Египет | Samhanin | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_the_Khedive_of_Egypt.svg | CC BY 3.0 | 2026-12-20 | нет |
| heraldry/egyptian/egypt_kingdom.svg | Королевство Египет | Samhanin | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Egypt_(1922%E2%80%931953).svg | CC BY 3.0 | 2026-12-20 | нет |
| heraldry/madagascan/merina.svg | Королевство Мерина (Имерина) | Samhanin | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_the_Merina_Kingdom.svg | CC BY 3.0 | 2026-12-20 | нет |
| heraldry/slavic/croatia_shs.svg | Государство словенцев, хорватов и сербов | Samhanin | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Croatia_(State_of_Slovenes%2C_Croats_and_Serbs).svg | CC BY 3.0 | 2026-12-20 | нет |
| heraldry/slavic/poland_lithuania_crown.svg | Королевство Польское и Великое княжество Литовское | Samhanin | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_the_Kingdom_of_Poland_and_the_Grand_Duchy_of_Lithuania.svg | CC BY 3.0 | 2026-12-20 | нет |

## SA-файлы — CC BY-SA (отдельный подсписок, не смешивать с процедурными гербами)

Использование: только как отдельные изображения без перерисовки и изменений; при распространении — та же лицензия CC BY-SA и указание автора.

| Файл в игре | Название герба | Автор / правообладатель | Источник (URL страницы файла) | Лицензия | Дата скачивания | Изменения |
|---|---|---|---|---|---|---|
| heraldry/amazonian/venezuela.svg | Герб Венесуэлы (1830–1836) | Milenioscuro | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Venezuela_(1830-1836).svg | CC BY-SA 3.0 | 2026-12-20 | нет |
| heraldry/anatolian/nicaea.svg | Никейская империя | Samhanin | https://commons.wikimedia.org/wiki/File:Attributed_arms_of_the_'Rey_de_Palialogre'.svg | CC BY-SA 3.0 | 2026-12-20 | нет |
| heraldry/anatolian/ottoman.svg | Османская империя | User: Felipe Fidelis Tobias | https://commons.wikimedia.org/wiki/File:Coat_of_Arms_of_the_Ottoman_Empire_(1846-1882).svg | CC BY-SA 4.0 | 2026-12-20 | нет |
| heraldry/andean/gran_colombia.svg | Великая Колумбия | Milenioscuro | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Gran_Colombia_(1821%E2%80%931830).svg | CC BY-SA 3.0 | 2026-12-20 | нет |
| heraldry/antarctic/british_antarctic_territory.svg | Британская антарктическая территория | vector version Masur | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_the_British_Antarctic_Territory.svg | CC BY-SA 2.5 | 2026-12-20 | нет |
| heraldry/arabic/kuwait_1921.svg | Кувейт (1921–1940) | SVG-image-maker | https://commons.wikimedia.org/wiki/File:Emblem_of_Kuwait_(1921%E2%80%931940).svg | CC BY-SA 4.0 | 2026-12-20 | нет |
| heraldry/arctic/nunavut_shield.svg | Щит герба Нунавута | Superbenjamin | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Nunavut_(escutcheon).svg | CC BY-SA 4.0 | 2026-12-20 | нет |
| heraldry/armenian/cilicia.svg | Киликийское армянское царство | Samhanin | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_the_Armenian_Kingdom_of_Cilicia.svg | CC BY-SA 3.0 | 2026-12-20 | нет |
| heraldry/british_isles/england.svg | Королевство Англия | {{U/MesserWoland | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_England.svg | CC BY-SA 2.5 | 2026-12-20 | нет |
| heraldry/british_isles/scotland_royal.svg | Королевство Шотландия (королевский герб) | Barryob , modified by Ipankonin | https://commons.wikimedia.org/wiki/File:Royal_coat_of_arms_of_Scotland.svg | CC BY-SA 3.0 | 2026-12-20 | нет |
| heraldry/caucasian/azerbaijan_adr.svg | Азербайджанская Демократическая Республика | Samhanin | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_the_Azerbaijan_Democratic_Republic.svg | CC BY-SA 3.0 | 2026-12-20 | нет |
| heraldry/egyptian/egypt_sultanate.svg | Султанат Египет | Sodacan | https://commons.wikimedia.org/wiki/File:Coat_of_Arms_of_the_Sultan_of_Egypt.svg | CC BY-SA 3.0 | 2026-12-20 | нет |
| heraldry/gallic/burgundy.svg | Герцогство Бургундия | Heralder | https://commons.wikimedia.org/wiki/File:Old_Arms_of_the_Dukes_of_Burgundy.svg | CC BY-SA 3.0 | 2026-12-20 | нет |
| heraldry/gallic/corsica.svg | Королевство Корсика | Samhanin | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_the_Kingdom_of_Corsica.svg | CC BY-SA 3.0 | 2026-12-20 | нет |
| heraldry/gallic/france_ancien.svg | Королевство Франция | Royal_Coat_of_Arms_of_France.svg : * Grand_Royal_Coat_of_Arms_of_France.svg : Sodacan derivative work: Sodacan ( talk ) derivative work: Sodacan ( talk ) | https://commons.wikimedia.org/wiki/File:Arms_of_the_Kingdom_of_France.svg | CC BY-SA 3.0 | 2026-12-20 | нет |
| heraldry/gallic/france_navarre.svg | Королевство Франция и Наварра | Sodacan | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_the_Kingdom_of_France_%26_Navarre_(Ancien).svg | CC BY-SA 4.0 | 2026-12-20 | нет |
| heraldry/germanic/bohemia.svg | Королевство Богемия | Redraw: Samhanin Historical original works: Hugo Gerhard Ströhl | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_the_Kingdom_of_Bohemia.svg | CC BY-SA 3.0 | 2026-12-20 | нет |
| heraldry/germanic/prussia.svg | Свободное государство Пруссия | TRAJAN 117 This W3C-unspecified vector image was created with Inkscape . | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Prussia_(1918%E2%80%931933).svg | CC BY-SA 3.0 | 2026-12-20 | нет |
| heraldry/hellenic/achaea.svg | Ахейское княжество | Constantine Plakidas | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_the_Principality_of_Achaea.svg | CC BY-SA 4.0 | 2026-12-20 | нет |
| heraldry/hellenic/cyprus.svg | Республика Кипр | Borb , modified by User:Di (they-them) | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Cyprus_(2006).svg | CC BY-SA 4.0 | 2026-12-20 | нет |
| heraldry/iberian/castile_1230.svg | Корона Кастилия | Heralder | https://commons.wikimedia.org/wiki/File:Royal_Coat_of_Arms_of_the_Crown_of_Castile_(1230-1284).svg | CC BY-SA 3.0 | 2026-12-20 | нет |
| heraldry/iberian/castile_1284.svg | Корона Кастилия | Heralder | https://commons.wikimedia.org/wiki/File:Royal_Coat_of_Arms_of_the_Crown_of_Castile_(1284-1390).svg | CC BY-SA 3.0 | 2026-12-20 | нет |
| heraldry/iberian/navarre.svg | Королевство Наварра | Tom Lemmens | https://commons.wikimedia.org/wiki/File:Coat_of_Arms_of_the_Kingdom_of_Navarre_(Variant).svg | CC BY-SA 3.0 | 2026-12-20 | нет |
| heraldry/italic/florence.svg | Флорентийская республика | F l a n k e r | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_the_House_of_Medici.svg | CC BY-SA 3.0 | 2026-12-20 | нет |
| heraldry/italic/naples.svg | Неаполитанское королевство | Heralder | https://commons.wikimedia.org/wiki/File:Arms_of_the_Kingdom_of_Naples.svg | CC BY-SA 3.0 | 2026-12-20 | нет |
| heraldry/italic/tuscany.svg | Великое герцогство Тоскана | F l a n k e r | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_the_Grand_Duchy_of_Tuscany_(1562-1737).svg | CC BY-SA 3.0 | 2026-12-20 | нет |
| heraldry/japanese/oda.svg | Мон рода Ода (Эйракусэн) | Shyoon1 | https://commons.wikimedia.org/wiki/File:Oda_Eirakusen.svg | CC BY-SA 3.0 | 2026-12-20 | нет |
| heraldry/levantine/cyprus_lusignan.svg | Королевство Кипр | This vector image includes elements that have been taken or adapted from this file: | https://commons.wikimedia.org/wiki/File:Coat_of_Arms_of_the_House_of_Lusignan_(Kings_of_Cyprus_and_Jerusalem).svg | CC BY-SA 4.0 | 2026-12-20 | нет |
| heraldry/levantine/hospitaller.svg | Госпитальеры (Мальтийский орден) | Constantine Plakidas | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_the_Knights_Hospitaller.svg | CC BY-SA 4.0 | 2026-12-20 | нет |
| heraldry/levantine/jerusalem.svg | Иерусалимское королевство | Heralder Cross by Katepanomegas | https://commons.wikimedia.org/wiki/File:Arms_of_the_Kingdom_of_Jerusalem.svg | CC BY-SA 3.0 | 2026-12-20 | нет |
| heraldry/melanesian/fiji.svg | Республика Фиджи | Simi Tukidia | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Fiji.svg | CC BY-SA 3.0 | 2026-12-20 | нет |
| heraldry/melanesian/vanuatu.svg | Республика Вануату | Sodacan | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Vanuatu.svg | CC BY-SA 3.0 | 2026-12-20 | нет |
| heraldry/polynesian/samoa.svg | Независимое Государство Самоа | Simitukidia | https://commons.wikimedia.org/wiki/File:Public_Seal_of_Samoa.svg | CC BY-SA 3.0 | 2026-12-20 | нет |
| heraldry/scandinavian/denmark.svg | Королевство Дания | Valentinian | https://commons.wikimedia.org/wiki/File:Arms_of_Denmark.svg | CC BY-SA 3.0 | 2026-12-20 | нет |
| heraldry/scandinavian/sweden.svg | Королевство Швеция | Sodacan | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Sweden.svg | CC BY-SA 4.0 | 2026-12-20 | нет |
| heraldry/southeast_asian/burma_konbaung.svg | Бирма (Конбаун) | Samhanin | https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_the_Konbaung_dynasty.svg | CC BY-SA 3.0 | 2026-12-20 | нет |
| heraldry/tibetan/tibet.svg | Тибет | Sodacan | https://commons.wikimedia.org/wiki/File:Emblem_of_Tibet.svg | CC BY-SA 3.0 | 2026-12-20 | нет |
| heraldry/tibetan/tibet_kingdom.svg | Королевство Тибет | Samhanin | https://commons.wikimedia.org/wiki/File:Circular_emblem_of_the_Kingdom_of_Tibet.svg | CC BY-SA 3.0 | 2026-12-20 | нет |
