"use strict";

/*
 * Lighting gels: number|name|RGB. What the makers publish as each gel's screen
 * colour (diffusion, reflectors and greys left out). A close match, not a
 * measurement: a real gel depends on the lamp behind it.
 *
 * From color-filter-sds, https://github.com/eosti/color-filter-sds
 * MIT License, Copyright (c) 2025 Reid Sox-Harris. (Full text: js/gel-data.LICENSE.txt)
 * Lee values from leefilters.com, Rosco (Roscolux) values from Rosco myColor.
 */
window.LXGelData = {
  lee: `002|Rose Pink|FF78DC
003|Lavender Tint|FAF0FA
004|Medium Bastard Amber|FFC8B4
007|Pale Yellow|FAFAD2
008|Dark Salmon|FC9B80
009|Pale Amber Gold|FCD7B3
010|Medium Yellow|FFFF00
013|Straw Tint|FCD89B
015|Deep Straw|FFCD00
017|Surprise Peach|E68C64
019|Fire|FF4600
020|Medium Amber|FFBE55
021|Gold Amber|FF8C32
022|Dark Amber|FF6900
024|Scarlet|FF5A64
025|Sunset Red|FF6E46
026|Bright Red|E6003C
027|Medium Red|C8003C
029|Plasa Red|E1003C
035|Light Pink|FFC8D2
036|Medium Pink|FFA0B9
046|Dark Magenta|DC005A
048|Rose Purple|E66EAF
049|Medium Purple|BE0091
052|Light Lavender|E6AAFA
053|Paler Lavender|E6E6FA
058|Lavender|B46EF0
061|Mist Blue|DCF5FF
063|Pale Blue|D2F5FF
068|Sky Blue|46B4F0
071|Tokyo Blue|0000B4
075|Evening Blue|64A0F0
079|Just Blue|3C8CD2
085|Deeper Blue|006EB9
088|Lime Green|DCFF64
089|Moss Green|5ADC5A
090|Dark Yellow Green|00BE00
100|Spring Yellow|F5FF00
101|Yellow|FFF500
102|Light Amber|FFDC5F
103|Straw|FCEACC
104|Deep Amber|FFDC00
105|Orange|FFA000
106|Primary Red|F00032
107|Light Rose|FFA5AF
108|English Rose|FCBEA9
109|Light Salmon|FFB2AF
110|Middle Rose|FFB4C8
111|Dark Pink|FF8CBE
113|Magenta|FF0064
115|Peacock Blue|00EBC8
116|Medium Blue-Green|00C8B9
117|Steel Blue|B4FAF5
118|Light Blue|00E1EB
119|Dark Blue|0078C8
120|Deep Blue|005FBE
121|LEE Green|B4FF64
122|Fern Green|78FA6E
124|Dark Green|00DC78
126|Mauve|BE009B
127|Smokey Pink|E16273
128|Bright Pink|FF50B4
131|Marine Blue|64FAD2
132|Medium Blue|00A0DC
134|Golden Amber|FAA873
135|Deep Golden Amber|FF5F00
136|Pale Lavender|F0BEE6
137|Special Lavender|C8B4E6
138|Pale Green|DCFFA0
139|Primary Green|4BC300
140|Summer Blue|87F0EB
141|Bright Blue|00D2E6
142|Pale Violet|AAAAF0
143|Pale Navy Blue|64BED2
144|No Colour Blue|5AE1E6
147|Apricot|FCB98C
148|Bright Rose|FF507D
151|Gold Tint|FFCDC3
152|Pale Gold|FFD2C1
153|Pale Salmon|FFC8C8
154|Pale Rose|FFD5CF
156|Chocolate|E1B48C
157|Pink|FF92A3
158|Deep Orange|FF8700
159|No Colour Straw|FFFAEB
161|Slate Blue|7DD2F5
162|Bastard Amber|FCDED8
164|Flame Red|FF3200
165|Daylight Blue|5AC8EB
169|Lilac Tint|FADCF0
170|Deep Lavender|E6AADC
172|Lagoon Blue|00DCDC
174|Dark Steel Blue|AFE1FA
176|Loving Amber|FFAAA0
179|Chrome Orange|FFBE00
180|Dark Lavender|A064E6
181|Congo Blue|5000AA
182|Light Red|F50000
183|Moonlight Blue|00D7E3
184|Cosmetic Peach|F0E1D7
186|Cosmetic Silver Rose|F8DCDD
187|Cosmetic Rouge|F5E4D7
188|Cosmetic Highlight|FFEBD7
189|Cosmetic Silver Moss|EEEDD8
192|Flesh Pink|FF8CB4
194|Surprise Pink|BE8CF0
195|Zenith Blue|006ED2
196|True Blue|78D2E6
197|Alice Blue|82AAE6
198|Palace Blue|6478C8
199|Regal Blue|6464E6
200|Double C.T. Blue|91BEF5
201|Full C.T. Blue|C3E1FA
202|Half C.T. Blue|D7F0FF
203|Quarter C.T. Blue|EBFCFF
204|Full C.T. Orange|FAC387
205|Half C.T. Orange|FCD9B1
206|Quarter C.T. Orange|FCEAD6
207|Full C.T. Orange + .3ND|F0B46B
208|Full C.T. Orange + .6ND|E6A550
212|L.C.T.Yellow (Y1)|FFFAD7
213|White Flame Green|E6FCDC
217|Blue Diffusion|F5FFFF
218|Eighth C.T. Blue|F5FFFF
219|LEE Fluorescent Green|9BDCAF
221|Blue Frost|F5FFFF
223|Eighth C.T. Orange|FFF3E8
224|Daylight Blue Frost|96A0BE
230|Super Correction L.C.T. Yellow|DCBE8C
232|Super Correction W.F. Green|EDBE83
236|H.M.I. (to Tungsten)|FAC795
237|C.I.D. (to Tungsten)|FCB292
238|C.S.I. (to Tungsten)|F5B9AA
241|LEE Fluorescent 5700 Kelvin|AADCC3
242|LEE Fluorescent 4300 Kelvin|B9E6B9
243|LEE Fluorescent 3600 Kelvin|CDF5AF
244|LEE Plus Green|E6FABE
245|Half Plus Green|F0FCD2
246|Quarter Plus Green|F5FFE6
247|LEE Minus Green|FAC3D7
248|Half Minus Green|FFE2E4
249|Quarter Minus Green|FFECF0
278|Eighth Plus Green|F3FFF3
279|Eighth Minus Green|FFF3F7
281|Three Quarter C.T. Blue|CDE6FA
283|One and a Half C.T. Blue|AFD9F5
285|Three Quarter C.T. Orange|FCCD94
286|One and a Half C.T. Orange|FFB464
287|Double C.T. Orange|FFA055
322|Soft Green|41F5BE
323|Jade|00E1AA
327|Forest Green|008C50
328|Follies Pink|FF64C8
332|Special Rose Pink|FF3787
343|Special Medium Lavender|8C00D2
345|Fuchsia Pink|CD6ED7
352|Glacier Blue|5AC8E1
353|Lighter Blue|61E8E3
354|Special Steel Blue|00F0D7
363|Special Medium Blue|006EC3
366|Cornflower|AAD2F0
441|Full C.T. Straw|FAC084
442|Half C.T. Straw|FCDCAD
443|Quarter C.T. Straw|FCEFDB
444|Eighth C.T. Straw|FAF3E8
500|Double New Colour Blue|B4D2FF
501|New Colour Blue (Robertson Blue)|D7EBFA
502|Half New Colour Blue|E1F0FF
503|Quarter New Colour Blue|F4FAFF
504|Waterfront Green|D2F5DC
505|Sally Green|E3FF5A
506|Marlene|FFDACE
507|Madge|F85000
508|Midnight Maya|5A46C3
525|Argent Blue|8EB4FA
550|ALD Gold|E3CA3C
600|Arctic White|98A8AA
601|Silver|90A0A0
642|Half Mustard Yellow|968200
650|Industry Sodium|C8A862
651|HI Sodium|FF9B5F
652|Urban Sodium|FF8246
653|LO Sodium|965500
700|Perfect Lavender|7D00CD
702|Special Pale Lavender|E6D2F0
703|Cold Lavender|D282DC
704|Lily|F0AAFA
705|Lily Frost|F0AAFA
706|King Fals Lavender|6E46C8
707|Ultimate Violet|6400B4
708|Cool Lavender|DCEBFA
709|Electric Lilac|C8C8FA
710|Spir Special Blue|8CA0F0
711|Cold Blue|AABEDC
712|Bedford Blue|A0BEF0
713|J.Winter Blue|003CA0
714|Elysian Blue|5A91D2
715|Cabana Blue|3C6EDC
716|Mikkel Blue|0064D2
717|Shanklin Frost|C3E1FA
718|Half Shanklin Frost|D4EDFA
719|Colour Wash Blue|9BC3F0
720|Durham Daylight Frost|C3E1FA
721|Berry Blue|0082E6
722|Bray Blue|008CD2
723|Virgin Blue|5082DC
724|Ocean Blue|69E1EB
725|Old Steel Blue|BEF2F3
727|QFD Blue|00A5B4
728|Steel Green|C8EBD2
729|Scuba Blue|00AFAA
730|Liberty Green|DCFFE6
731|Dirty Ice|E1FAD7
733|Damp Squib|EBF7CF
735|Velvet Green|00BE78
736|Twickenham Green|00AA00
738|JAS Green|AAFF00
740|Aurora Borealis Green|5A6E00
741|Mustard Yellow|826400
742|Bram Brown|E19B50
744|Dirty White|F8C882
746|Brown|6E3C00
747|Easy White|F5B99F
748|Seedy Pink|E96785
749|Hampshire Rose|FCD3CD
750|Durham Frost|FAF1FE
763|Wheat|FCF0D2
764|Sun Colour Straw|FCE6B4
765|LEE Yellow|FFE591
767|Oklahoma Yellow|FFE600
768|Egg Yolk Yellow|FFC600
770|Burnt Yellow|FFB400
773|Cardbox Amber|FCC5B2
774|Soft Amber Key 1|FCD2BE
775|Soft Amber Key 2|FCC6A5
776|Nectarine|FCBE9B
777|Rust|F58200
778|Millennium Gold|FF7600
779|Bastard Pink|FC9885
780|AS Golden Amber|FF6F00
787|Marius Red|B9003C
789|Blood Red|AA3C32
790|Moroccan Pink|FFB4A5
791|Moroccan Frost|F5B9AA
793|Vanity Fair|FF3CA0
794|Pretty n Pink|FFAFDC
795|Magical Magenta|FA46C8
797|Deep Purple|AF0096
798|Chrysalis Pink|A000BE
799|Special KH Lavender|3C00B4
801|Zircon Minus Green 1|FACDD7
802|Zircon Minus Green 2|FAE7EA
803|Zircon Minus Green 3|FCF2FA
806|Zircon Warm Amber 2|FFAA6E
807|Zircon Warm Amber 4|FFD291
808|Zircon Warm Amber 6|FFE4AA
809|Zircon Warm Amber 8|FFEBB4
813|Zircon Warm Amber 5 (O32)|FFC585
814|Zircon Warm Amber 9 (R31)|FFE3B1
815|Zircon Dark Density|A59D9B
816|Zircon Mid Density|C8C0BE
817|Zircon Pale Density|E6DFDC
818|Zircon Cool Blue 6|DCF3FF
819|Zircon Cool Blue 8|E8FBFF
820|Zircon Cool Blue 10|F0FEFF
821|Zircon UV Blue Blocker|FFB400
SC15|Special Cyan|EBFAEB
SC30|Special Cyan|CEFAE1
SC60|Special Cyan|AAF7CD`,
  rosco: `01|Light Bastard Amber|FBB39A
02|Bastard Amber|FFD1AC
03|Dark Bastard Amber|FBBA9A
04|Medium Bastard Amber|F9B09A
05|Rose Tint|FFD7D3
06|No Color Straw|FCFADB
07|Pale Yellow|FDFAD1
08|Pale Gold|FFE0B8
09|Pale Amber Gold|FFCB86
10|Medium Yellow|FFF200
11|Light Straw|FFD21A
12|Straw|FFF64D
14|Medium Straw|FCD419
15|Deep Straw|FECB00
16|Light Amber|FFC47D
17|Light Flame|FF934B
18|Flame|FF9343
19|Fire|FF390B
20|Medium Amber|FF871C
21|Golden Amber|FF6613
22|Deep Amber|FF430A
23|Orange|FF5A00
24|Scarlet|F50014
25|Orange Red|E51F00
26|Light Red|D70229
27|Medium Red|B00202
30|Light Salmon Pink|FF7A59
31|Salmon Pink|FF847F
32|Medium Salmon Pink|FF413C
33|No Color Pink|FFC2D0
34|Floral Pink|FF8D8D
35|Light Pink|FFA7BB
36|Medium Pink|FF6D96
37|Pale Rose Pink|F7B1CB
38|Light Rose|FFBBE2
39|Skelton Exotic Sangria|E800BC
40|Light Salmon|FF4F1F
41|Salmon|FF5D30
44|Middle Rose|FF33B5
45|Rose|EB016D
46|Magenta|BD045D
47|Light Rose Purple|CC4EB9
48|Rose Purple|C800CF
49|Medium Purple|C900E6
50|Mauve|BB002C
51|Surprise Pink|E6CBFF
52|Light Lavender|DDBFFF
53|Pale Lavender|E4DCFF
54|Special Lavender|E6C7FF
55|Lilac|C0AAFD
56|Dark Amethyst|8C2FFF
57|Lavender|B482FF
58|Deep Lavender|933FFD
59|Indigo|7200FF
60|No Color Blue|CCD8FF
61|Mist Blue|D3EAFF
62|Booster Blue|A1CEFF
63|Pale Blue|A4D3FF
64|Light Steel Blue|50AEFD
65|Daylight Blue|00A9FF
66|Cool Blue|94EAFF
67|Light Sky Blue|14A9FF
68|Parry Sky Blue|447DFF
69|Brilliant Blue|00A3F7
70|Nile Blue|6CE5FF
71|Sea Blue|0096C7
72|Azure Blue|55CCFF
73|Peacock Blue|00A4B8
74|Night Blue|4200FF
75|Twilight Blue|007AAC
76|Light Green Blue|005773
77|Green Blue|014E95
78|Trudy Blue|6F6FFF
79|Bright Blue|1626FF
80|Primary Blue|0048FF
81|Urban Blue|486FFF
82|Surprise Blue|4F34F8
83|Medium Blue|0228EC
84|Zephyr Blue|5767FF
85|Deep Blue|0049CE
86|Pea Green|89FA19
87|Pale Yellow Green|F0FFBA
88|Light Green|DCFE92
89|Moss Green|51F655
90|Dark Yellow Green|007F06
91|Primary Green|005E2C
92|Turquoise|19FFC1
93|Blue Green|01A3A0
94|Kelly Green|00985D
95|Medium Blue Green|009C91
96|Lime|F3FF6B
98|Medium Grey|8F8989
99|Chocolate|D08864
302|Pale Bastard Amber|FEE5CF
303|Warm Peach|FF8A4A
304|Pale Apricot|FABCA9
305|Rose Gold|F5BAB8
310|Daffodil|FFEF4F
312|Canary|FFEA00
313|Light Relief Yellow|FFE462
316|Gallo Gold|F7AA4F
317|Apricot|FF7418
318|Mayan Sun|FF6F29
321|Soft Golden Amber|FF943C
324|Cherry Red|F50F39
325|Henna Sky|E32B0C
331|Shell Pink|FF9D8D
332|Cherry Rose|FF2957
333|Blush Pink|F9C5D8
337|True Pink|FFAFC2
339|Broadway Pink|FF1283
342|Rose Pink|FF1562
343|Neon Pink|FF397F
344|Follies Pink|FF05D3
346|Tropical Magenta|FF2DD5
348|Purple Jazz|DA2DFF
349|Fisher Fuchsia|F000FF
351|Lavender Mist|EFDCFF
353|Lilly Lavender|C4ADFF
355|Pale Violet|A590FF
356|Middle Lavender|C38DFF
357|Royal Lavender|8A2BFF
358|Rose Indigo|8E0AEA
359|Medium Violet|683FFF
360|Clearwater|C9D1FF
361|Hemsley Blue|669EFC
363|Aquamarine|ABE9FF
364|Blue Bell|8CA9FF
365|Tharon Delft Blue|909FFF
366|Jordan Blue|29C0F9
367|Slate Blue|44A5FF
368|Winkler Blue|448AFF
369|Tahitian Blue|00C6FF
370|Italian Blue|01CDDF
371|Theatre Booster 1|A3A8FF
372|Theatre Booster 2|D9DCFF
373|Theatre Booster 3|E0E9FD
374|Sea Green|01A4A6
375|Cerulean Blue|00B5DE
376|Bermuda Blue|0087B1
377|Iris Purple|7124FF
378|Alice Blue|8474FD
381|Baldassari Blue|391DE6
382|Congo Blue|250070
383|Sapphire Blue|0022D1
384|Midnight Blue|0500D0
385|Royal Blue|4F02CF
386|Leaf Green|7BD300
388|Gaslight Green|D0F54E
389|Chroma Green|29F433
392|Pacific Green|009493
393|Emerald Green|007150
395|Teal Green|00726A
398|Neutral Grey|B0B4B9
2001|Storaro Red|E10700
2002|Storaro Orange|FF6C00
2003|Storaro Yellow|FFCB04
2004|Storaro Green|1F9201
2005|Storaro Cyan|0095A8
2006|Storaro Azure|0048FF
2007|Storaro Blue|3A54FF
2008|Storaro Indigo|4100D4
2009|Storaro Violet|630091
3150|Industrial Vapor|D9D473
3152|Urban Vapor|F5802C
3202|Full Blue CTB|909FFF
3203|Three Quarter Blue CTB|B4BEFF
3204|Half Blue CTB|C9D1FF
3206|Third Blue CTB|D6DCFF
3208|Quarter Blue CTB|E8ECFF
3216|Eighth Blue CTB|EEF1FF
3220|Double Blue CTB|3A54FF
3304|Tough Plusgreen|DCFE92
3308|Tough Minusgreen|F7B1CB
3309|3/4 Minusgreen|FFBFDA
3310|Fluorofilter|FF8170
3313|Tough 1/2 Minusgreen|F9C5D8
3314|Tough 1/4 Minusgreen|FBD7E3
3315|Tough 1/2 Plusgreen|F0FFBA
3316|Tough 1/4 Plusgreen|F2FDCA
3317|Tough 1/8 Plusgreen|F9FFE3
3318|Tough 1/8 Minusgreen|FDEBF3
3405|Roscosun 85 N.3|B16B2B
3406|Roscosun 85 N.6|925324
3407|Roscosun CTO|F78D1F
3408|Roscosun 1/2 CTO|FCC286
3409|Roscosun 1/4 CTO|FFE2B5
3410|Roscosun 1/8 CTO|FFF1DA
3411|Roscosun 3/4 CTO|F7AA4F
3441|Full Straw (CTS)|F7B14F
3442|Half Straw (1/2 CTS)|FFD3A8
3443|Quarter Straw (1/4 CTS)|FFE7D1
3444|Eighth Straw (1/8 CTS)|FFF2E6
4215|CalColor 15 Blue|CAC9FF
4230|CalColor 30 Blue|A298FF
4260|CalColor 60 Blue|755FFF
4290|CalColor 90 Blue|5722F1
4307|CalColor 7.5 Cyan|F0FBFF
4315|CalColor 15 Cyan|E7F5F8
4330|CalColor 30 Cyan|B9E3EC
4360|CalColor 60 Cyan|6CCBDA
4390|CalColor 90 Cyan|3FBACA
4415|CalColor 15 Green|CBFF9D
4430|CalColor 30 Green|97F459
4460|CalColor 60 Green|40DC00
4490|CalColor 90 Green|27B900
4515|CalColor 15 Yellow|FFFCD2
4530|CalColor 30 Yellow|FFFAC3
4560|CalColor 60 Yellow|FFF685
4590|CalColor 90 Yellow|FFF32B
4615|CalColor 15 Red|F5BBB0
4630|CalColor 30 Red|F5AD9F
4660|CalColor 60 Red|FF7859
4690|CalColor 90 Red|FF2B2B
4715|CalColor 15 Magenta|F8C1D9
4730|CalColor 30 Magenta|F5A3C7
4760|CalColor 60 Magenta|F173AC
4790|CalColor 90 Magenta|EC008C
4815|CalColor 15 Pink|F8BAC7
4830|CalColor 30 Pink|F599AB
4860|CalColor 60 Pink|F27089
4890|CalColor 90 Pink|EF486B
4930|CalColor 30 Lavender|D396FF
4960|CalColor 60 Lavender|B356F4
4990|CalColor 90 Lavender|9900E0`
};
