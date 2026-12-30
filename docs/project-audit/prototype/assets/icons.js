/* ============================================================================
   icons_v2.js — Calm Minimal icon set (docs/UI_DESIGN_SPEC.md §5)
   ----------------------------------------------------------------------------
   GENERATED from the approved mockup atlas icon source. Edit the source set and
   regenerate rather than hand-editing the path data below.

   - 2.5D icons (things: categories, wallets, features): a gradient face over a
     1.3px extrusion in the deep tone, with white/light details. The hex values
     in HUE are the icon artwork palette, not UI colours: UI code must still use
     tokens only.
   - Line glyphs (actions, status): duotone, currentColor + a 32% layer.
   - iconFor(entity) maps stored data to an icon key without rewriting it:
     entity.iconKey first, then the legacy emoji in entity.icon, then (when the
     emoji is unknown or the generic box) the category name in entity.label,
     then the wallet type, else 'other'.

   window.MTIcons = { tile, svg, glyph, iconFor, keyForEmoji, keyForLabel, emojiFor, has, ensureDefs, names }
   ============================================================================ */
;(function (root) {
  'use strict'

  const HUE = {"blue":["#BCD2FF","#4F86F7","#2D5FCC"],"green":["#B7E9CA","#3DB47A","#1F7F52"],"amber":["#FFE39C","#F2B53A","#C2841B"],"coral":["#FFC3B8","#EE7A68","#BF4A3B"],"purple":["#DACEFF","#8C6EF2","#5C40C4"],"teal":["#ABECE6","#2DB6AD","#1A807A"],"slate":["#DEE3EB","#8D9AAE","#5B6779"],"pink":["#FFCBDF","#EE6FA3","#BF3F75"],"orange":["#FFD2AB","#F59247","#C5621E"]}
  const ICO = {"wallet":["blue","<path d=\"M6 6.4 15.6 3.6a1.6 1.6 0 0 1 2 1.1l.5 1.7z\"/><rect x=\"3\" y=\"6\" width=\"18\" height=\"14\" rx=\"3.5\"/>","<rect x=\"14\" y=\"10.6\" width=\"7\" height=\"5.2\" rx=\"2.6\" fill=\"D\"/><circle cx=\"16.8\" cy=\"13.2\" r=\"1.15\" fill=\"L\"/><rect x=\"5.5\" y=\"8.4\" width=\"6\" height=\"1.5\" rx=\".75\" fill=\"W\" opacity=\".55\"/>"],
    "bank":["blue","<path d=\"M12 2.8 21 7.5v1.9H3V7.5z\"/><rect x=\"4.6\" y=\"10.6\" width=\"3\" height=\"6.6\" rx=\".9\"/><rect x=\"10.5\" y=\"10.6\" width=\"3\" height=\"6.6\" rx=\".9\"/><rect x=\"16.4\" y=\"10.6\" width=\"3\" height=\"6.6\" rx=\".9\"/><rect x=\"3\" y=\"17.8\" width=\"18\" height=\"2.7\" rx=\"1.1\"/>","<circle cx=\"12\" cy=\"6.6\" r=\"1.2\" fill=\"L\"/>"],
    "cash":["green","<rect x=\"2.5\" y=\"6\" width=\"19\" height=\"12\" rx=\"2.6\"/>","<circle cx=\"12\" cy=\"12\" r=\"3\" fill=\"L\"/><path d=\"M12 10.4v3.2\" stroke=\"D\" stroke-width=\"1.4\" stroke-linecap=\"round\"/><circle cx=\"5.6\" cy=\"9.2\" r=\"1\" fill=\"L\"/><circle cx=\"18.4\" cy=\"14.8\" r=\"1\" fill=\"L\"/>"],
    "ewallet":["teal","<rect x=\"6\" y=\"2.5\" width=\"12\" height=\"18\" rx=\"3\"/>","<rect x=\"7.8\" y=\"5\" width=\"8.4\" height=\"10.8\" rx=\"1.5\" fill=\"L\"/><circle cx=\"12\" cy=\"10.4\" r=\"2.6\" fill=\"amber.M\"/><circle cx=\"12\" cy=\"10.4\" r=\"1.1\" fill=\"amber.L\"/><rect x=\"10\" y=\"17.4\" width=\"4\" height=\"1.2\" rx=\".6\" fill=\"D\"/>"],
    "card":["purple","<rect x=\"2.5\" y=\"5\" width=\"19\" height=\"13.5\" rx=\"2.8\"/>","<rect x=\"2.5\" y=\"8.3\" width=\"19\" height=\"2.6\" fill=\"D\"/><rect x=\"5\" y=\"13.2\" width=\"4.2\" height=\"3\" rx=\".8\" fill=\"amber.L\"/><rect x=\"12\" y=\"14.2\" width=\"6.5\" height=\"1.3\" rx=\".65\" fill=\"L\"/>"],
    "gold":["amber","<path d=\"M8.4 4.5h7.2l1.7 4H6.7z\"/><path d=\"M6.2 10h11.6l3.2 9.5H3z\"/>","<path d=\"M8.2 11.4h3.4l-.9 2.8H7.2z\" fill=\"W\" opacity=\".6\"/><path d=\"M9.3 5.6h2.4l-.5 1.6H8.7z\" fill=\"W\" opacity=\".6\"/>"],
    "crypto":["orange","<circle cx=\"12\" cy=\"11.6\" r=\"8.6\"/>","<circle cx=\"12\" cy=\"11.6\" r=\"6.3\" fill=\"none\" stroke=\"L\" stroke-width=\"1.1\"/><path d=\"M10 8h2.9a1.8 1.8 0 0 1 0 3.6H10zM10 11.6h3.3a1.85 1.85 0 0 1 0 3.7H10zM10 8v7.3M11.4 6.6V8M11.4 15.3v1.4\" fill=\"none\" stroke=\"W\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/>"],
    "fcd":["teal","<circle cx=\"12\" cy=\"11.6\" r=\"8.6\"/>","<circle cx=\"12\" cy=\"11.6\" r=\"6.3\" fill=\"none\" stroke=\"L\" stroke-width=\"1.1\"/><path d=\"M14.3 9c-.4-.8-1.3-1.3-2.4-1.3-1.4 0-2.4.8-2.4 1.8 0 2.5 5 1.4 5 4 0 1.1-1.1 1.9-2.6 1.9-1.2 0-2.1-.5-2.6-1.3M11.9 6.4v1.3M11.9 15.4v1.3\" fill=\"none\" stroke=\"W\" stroke-width=\"1.4\" stroke-linecap=\"round\"/>"],
    "coins":["amber","<circle cx=\"12\" cy=\"11.6\" r=\"8.6\"/>","<circle cx=\"12\" cy=\"11.6\" r=\"6.3\" fill=\"none\" stroke=\"L\" stroke-width=\"1.1\"/><path d=\"M10 8h2.9a1.8 1.8 0 0 1 0 3.6H10zM10 11.6h3.3a1.85 1.85 0 0 1 0 3.7H10zM10 8v7.3M11.6 6.6v10.1\" fill=\"none\" stroke=\"W\" stroke-width=\"1.4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/>"],
    "cashback":["green","<circle cx=\"12\" cy=\"11.6\" r=\"8.6\"/>","<circle cx=\"12\" cy=\"11.6\" r=\"6.3\" fill=\"none\" stroke=\"L\" stroke-width=\"1.1\"/><path d=\"M9.2 10.2a3.2 3.2 0 1 1 .4 3.4\" stroke=\"W\" stroke-width=\"1.6\" fill=\"none\" stroke-linecap=\"round\"/><path d=\"M9 7.6v2.8h2.8\" stroke=\"W\" stroke-width=\"1.6\" fill=\"none\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>"],
    "food":["orange","<path d=\"M3 11h18a9 9 0 0 1-18 0z\"/>","<rect x=\"2.2\" y=\"10\" width=\"19.6\" height=\"2.2\" rx=\"1.1\" fill=\"D\"/><path d=\"M14.2 3.4 10 9.4M17.6 4 12.6 9.4\" stroke=\"slate.D\" stroke-width=\"1.5\" stroke-linecap=\"round\"/><path d=\"M6.4 14.2h3.6\" stroke=\"W\" stroke-width=\"1.4\" stroke-linecap=\"round\" opacity=\".6\"/>"],
    "coffee":["amber","<path d=\"M4.5 8.2h12v6.3a5 5 0 0 1-5 5h-2a5 5 0 0 1-5-5z\"/>","<path d=\"M16.5 10.2h1.2a2.5 2.5 0 0 1 0 5h-1.5\" fill=\"none\" stroke=\"D\" stroke-width=\"1.8\"/><rect x=\"4.5\" y=\"8.2\" width=\"12\" height=\"2.2\" rx=\"1\" fill=\"D\"/><path d=\"M8.5 3.4c-.8 1 .8 1.7 0 2.7M12.5 3.4c-.8 1 .8 1.7 0 2.7\" stroke=\"slate.M\" stroke-width=\"1.3\" stroke-linecap=\"round\" fill=\"none\"/><rect x=\"6.5\" y=\"12\" width=\"1.6\" height=\"4.5\" rx=\".8\" fill=\"W\" opacity=\".5\"/>"],
    "shopping":["pink","<path d=\"M5 8h14l-1 11.3a2 2 0 0 1-2 1.7H8a2 2 0 0 1-2-1.7z\"/>","<path d=\"M9 9.8V6.6a3 3 0 0 1 6 0v3.2\" fill=\"none\" stroke=\"D\" stroke-width=\"1.7\" stroke-linecap=\"round\"/><rect x=\"7.2\" y=\"11\" width=\"1.7\" height=\"6\" rx=\".85\" fill=\"W\" opacity=\".5\"/>"],
    "basket":["green","<path d=\"M2.8 9.5h18.4l-1.9 9.1a2 2 0 0 1-2 1.6H6.7a2 2 0 0 1-2-1.6z\"/>","<path d=\"M7.6 9.5 10.2 4M16.4 9.5 13.8 4\" stroke=\"slate.D\" stroke-width=\"1.6\" stroke-linecap=\"round\"/><path d=\"M9 12.5v4.5M12 12.5v4.5M15 12.5v4.5\" stroke=\"L\" stroke-width=\"1.4\" stroke-linecap=\"round\"/>"],
    "car":["blue","<path d=\"M4 12.4 5.8 7.5A2.6 2.6 0 0 1 8.2 6h7.6a2.6 2.6 0 0 1 2.4 1.5l1.8 4.9V17a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17z\"/><rect x=\"5\" y=\"17\" width=\"3.4\" height=\"3.4\" rx=\"1.1\"/><rect x=\"15.6\" y=\"17\" width=\"3.4\" height=\"3.4\" rx=\"1.1\"/>","<path d=\"M7.2 11.3 8.3 8.2h7.4l1.1 3.1z\" fill=\"L\"/><circle cx=\"7.4\" cy=\"14.5\" r=\"1.2\" fill=\"amber.L\"/><circle cx=\"16.6\" cy=\"14.5\" r=\"1.2\" fill=\"amber.L\"/>"],
    "train":["teal","<rect x=\"5\" y=\"2.8\" width=\"14\" height=\"15.4\" rx=\"4\"/>","<rect x=\"7\" y=\"5.6\" width=\"10\" height=\"5\" rx=\"1.5\" fill=\"L\"/><circle cx=\"8.6\" cy=\"14.4\" r=\"1.15\" fill=\"W\"/><circle cx=\"15.4\" cy=\"14.4\" r=\"1.15\" fill=\"W\"/><path d=\"M8 18.8 6.6 21.2M16 18.8l1.4 2.4\" stroke=\"D\" stroke-width=\"1.7\" stroke-linecap=\"round\"/>"],
    "health":["coral","<rect x=\"3\" y=\"6.5\" width=\"18\" height=\"13\" rx=\"3\"/>","<path d=\"M9 6.5V5.2A1.7 1.7 0 0 1 10.7 3.5h2.6A1.7 1.7 0 0 1 15 5.2v1.3\" fill=\"none\" stroke=\"D\" stroke-width=\"1.6\"/><path d=\"M12 9.8v6.4M8.8 13h6.4\" stroke=\"W\" stroke-width=\"2.3\" stroke-linecap=\"round\"/>"],
    "ticket":["purple","<path d=\"M3 7.5A1.5 1.5 0 0 1 4.5 6h15A1.5 1.5 0 0 1 21 7.5V10a2 2 0 0 0 0 4v2.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 16.5V14a2 2 0 0 0 0-4z\"/>","<path d=\"M15.2 7.6v8.8\" stroke=\"L\" stroke-width=\"1.3\" stroke-dasharray=\"1.4 1.6\"/><path d=\"m9.2 9.3.9 1.8 2 .3-1.45 1.4.35 2-1.8-.95-1.8.95.35-2-1.45-1.4 2-.3z\" fill=\"W\"/>"],
    "privilege":["pink","<path d=\"M3 7.5A1.5 1.5 0 0 1 4.5 6h15A1.5 1.5 0 0 1 21 7.5V10a2 2 0 0 0 0 4v2.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 16.5V14a2 2 0 0 0 0-4z\"/>","<path d=\"M15.2 7.6v8.8\" stroke=\"L\" stroke-width=\"1.3\" stroke-dasharray=\"1.4 1.6\"/><circle cx=\"7.9\" cy=\"9.9\" r=\"1.2\" fill=\"W\"/><circle cx=\"11.3\" cy=\"14\" r=\"1.2\" fill=\"W\"/><path d=\"m7.6 14.4 4-4.8\" stroke=\"W\" stroke-width=\"1.4\" stroke-linecap=\"round\"/>"],
    "bolt":["amber","<path d=\"M13.6 2.5 5 13.6h6.1l-1.6 7.9 8.6-11.2h-6.2z\"/>","<path d=\"M12.2 5.4 8 10.9h2\" stroke=\"W\" stroke-width=\"1.2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" fill=\"none\" opacity=\".65\"/>"],
    "water":["blue","<path d=\"M12 3s6.5 7 6.5 11.2a6.5 6.5 0 0 1-13 0C5.5 10 12 3 12 3z\"/>","<path d=\"M8.9 14.4a3.2 3.2 0 0 0 2.4 3\" stroke=\"W\" stroke-width=\"1.5\" stroke-linecap=\"round\" fill=\"none\" opacity=\".75\"/>"],
    "phone":["slate","<rect x=\"6.5\" y=\"2.5\" width=\"11\" height=\"18\" rx=\"2.8\"/>","<rect x=\"8\" y=\"5\" width=\"8\" height=\"11.6\" rx=\"1.2\" fill=\"L\"/><rect x=\"10.2\" y=\"17.6\" width=\"3.6\" height=\"1.1\" rx=\".55\" fill=\"D\"/><rect x=\"9.2\" y=\"6.6\" width=\"3.6\" height=\"1.3\" rx=\".65\" fill=\"blue.M\"/><rect x=\"9.2\" y=\"9\" width=\"5.6\" height=\"1.3\" rx=\".65\" fill=\"slate.M\"/>"],
    "internet":["teal","<rect x=\"3.5\" y=\"13\" width=\"17\" height=\"6.5\" rx=\"2.2\"/>","<path d=\"M7.4 9.4a6.6 6.6 0 0 1 9.2 0M9.6 11.3a3.4 3.4 0 0 1 4.8 0\" stroke=\"M\" stroke-width=\"1.9\" stroke-linecap=\"round\" fill=\"none\"/><circle cx=\"7.4\" cy=\"16.2\" r=\"1\" fill=\"W\"/><circle cx=\"10.4\" cy=\"16.2\" r=\"1\" fill=\"L\"/><rect x=\"13\" y=\"15.6\" width=\"4.6\" height=\"1.2\" rx=\".6\" fill=\"D\"/>"],
    "home":["orange","<path d=\"M3.5 11 12 3.8l8.5 7.2V19a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 19z\"/>","<rect x=\"10\" y=\"14\" width=\"4\" height=\"6.5\" rx=\"1\" fill=\"D\"/><rect x=\"6.2\" y=\"11.8\" width=\"2.7\" height=\"2.7\" rx=\".6\" fill=\"L\"/><rect x=\"15.1\" y=\"11.8\" width=\"2.7\" height=\"2.7\" rx=\".6\" fill=\"L\"/>"],
    "education":["purple","<path d=\"M3.5 5.5A1.5 1.5 0 0 1 5 4h7v16H5a1.5 1.5 0 0 1-1.5-1.5z\"/><path d=\"M20.5 5.5A1.5 1.5 0 0 0 19 4h-7v16h7a1.5 1.5 0 0 0 1.5-1.5z\"/>","<path d=\"M12 4v16\" stroke=\"D\" stroke-width=\"1.2\"/><path d=\"M6 8h3.6M6 10.8h3.6M14.4 8H18M14.4 10.8H18\" stroke=\"L\" stroke-width=\"1.3\" stroke-linecap=\"round\"/>"],
    "gift":["coral","<rect x=\"4\" y=\"10.5\" width=\"16\" height=\"10\" rx=\"1.8\"/><rect x=\"3\" y=\"7\" width=\"18\" height=\"4.2\" rx=\"1.4\"/>","<rect x=\"10.8\" y=\"7\" width=\"2.4\" height=\"13.5\" fill=\"amber.M\"/><path d=\"M12 7C10.2 3.6 6.6 4.6 8.2 7M12 7c1.8-3.4 5.4-2.4 3.8 0\" stroke=\"amber.D\" stroke-width=\"1.5\" fill=\"none\" stroke-linecap=\"round\"/>"],
    "travel":["blue","<path d=\"M20.6 3.4a1.5 1.5 0 0 0-2.1 0L14.9 7 6.2 4.6 4.5 6.3l7.1 4.3-3.7 3.7-2.6-.4-1.5 1.5 3.5 1.7 1.7 3.5 1.5-1.5-.4-2.6 3.7-3.7 4.3 7.1 1.7-1.7L17.5 9.6l3.1-3.6a1.5 1.5 0 0 0 0-2.6z\"/>",""],
    "pet":["amber","<path d=\"M12 11.2c-3.2 0-5.6 3.5-5.6 5.8 0 1.6 1.3 2.5 2.8 2.5 1.2 0 1.8-.6 2.8-.6s1.6.6 2.8.6c1.5 0 2.8-.9 2.8-2.5 0-2.3-2.4-5.8-5.6-5.8z\"/><ellipse cx=\"5.6\" cy=\"10\" rx=\"1.8\" ry=\"2.2\"/><ellipse cx=\"9.4\" cy=\"6.2\" rx=\"1.9\" ry=\"2.4\"/><ellipse cx=\"14.6\" cy=\"6.2\" rx=\"1.9\" ry=\"2.4\"/><ellipse cx=\"18.4\" cy=\"10\" rx=\"1.8\" ry=\"2.2\"/>",""],
    "shield":["green","<path d=\"M12 2.8 19.5 5.6v6c0 4.6-3.2 8.2-7.5 9.6-4.3-1.4-7.5-5-7.5-9.6v-6z\"/>","<path d=\"m8.6 12 2.3 2.3 4.5-4.7\" stroke=\"W\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" fill=\"none\"/>"],
    "tv":["coral","<rect x=\"3\" y=\"4.5\" width=\"18\" height=\"12.5\" rx=\"2.6\"/><rect x=\"8\" y=\"18.2\" width=\"8\" height=\"2\" rx=\"1\"/>","<path d=\"M10.4 8.3v5.4l4.7-2.7z\" fill=\"W\"/>"],
    "salary":["orange","<rect x=\"3\" y=\"7.5\" width=\"18\" height=\"12.5\" rx=\"2.4\"/>","<path d=\"M9 7.5V6a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 6v1.5\" fill=\"none\" stroke=\"D\" stroke-width=\"1.6\"/><rect x=\"3\" y=\"12.2\" width=\"18\" height=\"1.6\" fill=\"D\"/><rect x=\"10.4\" y=\"11.2\" width=\"3.2\" height=\"3.6\" rx=\".8\" fill=\"L\"/>"],
    "laptop":["slate","<rect x=\"5\" y=\"4.5\" width=\"14\" height=\"10.5\" rx=\"1.8\"/><path d=\"M2.5 16.5h19l-.9 2.2a1.6 1.6 0 0 1-1.5 1H4.9a1.6 1.6 0 0 1-1.5-1z\"/>","<rect x=\"6.6\" y=\"6.1\" width=\"10.8\" height=\"7.3\" rx=\".8\" fill=\"L\"/><path d=\"M8.5 9.8l1.8-1.6 1.6 1.4 2.6-2\" stroke=\"blue.M\" stroke-width=\"1.3\" fill=\"none\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>"],
    "invest":["green","<rect x=\"3.5\" y=\"13\" width=\"4.2\" height=\"7.5\" rx=\"1.2\"/><rect x=\"9.9\" y=\"10\" width=\"4.2\" height=\"10.5\" rx=\"1.2\"/><rect x=\"16.3\" y=\"6.5\" width=\"4.2\" height=\"14\" rx=\"1.2\"/>","<path d=\"M3.8 9.5 8.6 5.4l3 2.2 5.4-4.6\" stroke=\"D\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" fill=\"none\"/><path d=\"M14.4 3h2.8v2.8\" stroke=\"D\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" fill=\"none\"/>"],
    "interest":["purple","<path d=\"M12 2.6l2.3 1.7 2.9-.2.9 2.8 2.4 1.7-1 2.7 1 2.7-2.4 1.7-.9 2.8-2.9-.2L12 20.4l-2.3-1.7-2.9.2-.9-2.8-2.4-1.7 1-2.7-1-2.7 2.4-1.7.9-2.8 2.9.2z\"/>","<circle cx=\"9.4\" cy=\"9\" r=\"1.4\" fill=\"W\"/><circle cx=\"14.6\" cy=\"14.2\" r=\"1.4\" fill=\"W\"/><path d=\"m8.8 14.8 6.4-6.4\" stroke=\"W\" stroke-width=\"1.6\" stroke-linecap=\"round\"/>"],
    "transfer":["blue","<path d=\"M3.5 6h11.5V3.3L20.5 7.5 15 11.7V9H3.5z\"/><path d=\"M20.5 15H9v-2.7L3.5 16.5 9 20.7V18h11.5z\"/>",""],
    "game":["purple","<path d=\"M7.2 7h9.6a5 5 0 0 1 4.8 6.3l-1.1 4.1a2.6 2.6 0 0 1-4.4 1.1L14 16.4h-4l-2.1 2.1a2.6 2.6 0 0 1-4.4-1.1l-1.1-4.1A5 5 0 0 1 7.2 7z\"/>","<path d=\"M7.6 9.9v4.2M5.5 12h4.2\" stroke=\"W\" stroke-width=\"1.7\" stroke-linecap=\"round\"/><circle cx=\"15.8\" cy=\"10.7\" r=\"1.15\" fill=\"amber.L\"/><circle cx=\"18\" cy=\"13\" r=\"1.15\" fill=\"L\"/>"],
    "tax":["slate","<rect x=\"4.5\" y=\"2.5\" width=\"15\" height=\"19\" rx=\"2.6\"/>","<rect x=\"7.2\" y=\"5.2\" width=\"9.6\" height=\"1.6\" rx=\".8\" fill=\"L\"/><circle cx=\"9.6\" cy=\"10.4\" r=\"1.45\" fill=\"W\"/><circle cx=\"14.4\" cy=\"15.6\" r=\"1.45\" fill=\"W\"/><path d=\"m9 16.2 6-6.4\" stroke=\"W\" stroke-width=\"1.6\" stroke-linecap=\"round\"/><rect x=\"7.2\" y=\"18.4\" width=\"5\" height=\"1.3\" rx=\".65\" fill=\"D\"/>"],
    "toy":["orange","<circle cx=\"6.4\" cy=\"6.4\" r=\"2.8\"/><circle cx=\"17.6\" cy=\"6.4\" r=\"2.8\"/><circle cx=\"12\" cy=\"12.6\" r=\"7.6\"/>","<circle cx=\"6.4\" cy=\"6.4\" r=\"1.2\" fill=\"L\"/><circle cx=\"17.6\" cy=\"6.4\" r=\"1.2\" fill=\"L\"/><ellipse cx=\"12\" cy=\"14.6\" rx=\"3\" ry=\"2.3\" fill=\"L\"/><circle cx=\"12\" cy=\"13.8\" r=\".95\" fill=\"D\"/><circle cx=\"9.3\" cy=\"10.8\" r=\".95\" fill=\"D\"/><circle cx=\"14.7\" cy=\"10.8\" r=\".95\" fill=\"D\"/>"],
    "clothes":["blue","<path d=\"M8.6 3.4 4 5.7 2.4 10.4l3.4 1.5.9-1.5v9.4a1.2 1.2 0 0 0 1.2 1.2h8.2a1.2 1.2 0 0 0 1.2-1.2v-9.4l.9 1.5 3.4-1.5L20 5.7l-4.6-2.3a3.5 3.5 0 0 1-6.8 0z\"/>","<path d=\"M8.9 3.6a3.2 3.2 0 0 0 6.2 0\" stroke=\"D\" stroke-width=\"1.3\" fill=\"none\"/><rect x=\"8.4\" y=\"11.4\" width=\"1.6\" height=\"6.6\" rx=\".8\" fill=\"W\" opacity=\".5\"/>"],
    "household":["teal","<rect x=\"6.2\" y=\"9.4\" width=\"11.6\" height=\"12.1\" rx=\"3\"/><rect x=\"10\" y=\"6\" width=\"4\" height=\"4\" rx=\".8\"/><path d=\"M8.6 2.8h6.6a1 1 0 0 1 1 1v2.3h-1.6V4.6H8.6z\"/>","<rect x=\"8.6\" y=\"12.6\" width=\"6.8\" height=\"5.6\" rx=\"1.3\" fill=\"L\"/><circle cx=\"12\" cy=\"15.4\" r=\"1.3\" fill=\"M\"/><rect x=\"7.6\" y=\"11\" width=\"1.5\" height=\"8\" rx=\".75\" fill=\"W\" opacity=\".45\"/>"],
    "party":["purple","<path d=\"M3.4 20.6 8.3 7.7l8 8z\"/>","<path d=\"M5.9 14.1l3.9 4M4.7 17.3l2 2\" stroke=\"W\" stroke-width=\"1.4\" stroke-linecap=\"round\" opacity=\".6\"/><path d=\"M12.6 9.4c.9-2.4 3.4-2.2 4.4-4.6\" stroke=\"amber.M\" stroke-width=\"1.6\" stroke-linecap=\"round\" fill=\"none\"/><path d=\"M15.4 12.8c1.8-.9 3.6.2 5.2-.9\" stroke=\"teal.M\" stroke-width=\"1.6\" stroke-linecap=\"round\" fill=\"none\"/><circle cx=\"11.6\" cy=\"3.8\" r=\"1.15\" fill=\"coral.M\"/><circle cx=\"20\" cy=\"8\" r=\"1.15\" fill=\"blue.M\"/><circle cx=\"17.6\" cy=\"17.4\" r=\"1\" fill=\"pink.M\"/>"],
    "spa":["green","<path d=\"M12 3.6c2.4 2.4 3.5 5.3 3.5 8.2S14 17.4 12 18.8c-2-1.4-3.5-4.1-3.5-7S9.6 6 12 3.6z\"/><path d=\"M2.8 9.4c3.4-.1 6.3 1.5 7.7 4.4.9 1.8 1.2 3.6 1.2 5-2.9.2-5.5-.8-7.1-3.1-1.3-1.8-1.8-4.1-1.8-6.3z\"/><path d=\"M21.2 9.4c-3.4-.1-6.3 1.5-7.7 4.4-.9 1.8-1.2 3.6-1.2 5 2.9.2 5.5-.8 7.1-3.1 1.3-1.8 1.8-4.1 1.8-6.3z\"/>","<path d=\"M12 7.4v8.6\" stroke=\"W\" stroke-width=\"1.3\" stroke-linecap=\"round\" opacity=\".55\"/><path d=\"M4.5 21h15\" stroke=\"teal.M\" stroke-width=\"1.6\" stroke-linecap=\"round\"/>"],
    "moneybag":["amber","<path d=\"M8.8 3.2h6.4l-1.7 3.5c3.7 1.5 6.7 5.3 6.7 9.1 0 3-2.3 4.8-5.4 4.8H9.2c-3.1 0-5.4-1.8-5.4-4.8 0-3.8 3-7.6 6.7-9.1z\"/>","<path d=\"M9.4 6.8h5.2\" stroke=\"D\" stroke-width=\"1.7\" stroke-linecap=\"round\"/><g transform=\"translate(12 14.1) scale(.78) translate(-11.9 -11.6)\"><path d=\"M14.3 9c-.4-.8-1.3-1.3-2.4-1.3-1.4 0-2.4.8-2.4 1.8 0 2.5 5 1.4 5 4 0 1.1-1.1 1.9-2.6 1.9-1.2 0-2.1-.5-2.6-1.3M11.9 6.4v1.3M11.9 15.4v1.3\" fill=\"none\" stroke=\"W\" stroke-width=\"1.9\" stroke-linecap=\"round\"/></g>"],
    "heart":["coral","<path d=\"M12 20.6S2.8 15.3 2.8 9.1A4.7 4.7 0 0 1 12 7.2a4.7 4.7 0 0 1 9.2 1.9c0 6.2-9.2 11.5-9.2 11.5z\"/>","<path d=\"M6.2 8.6a2.5 2.5 0 0 1 2.3-1.7\" stroke=\"W\" stroke-width=\"1.6\" stroke-linecap=\"round\" fill=\"none\" opacity=\".7\"/>"],
    "beauty":["pink","<rect x=\"7.6\" y=\"12.2\" width=\"8.8\" height=\"9.3\" rx=\"1.6\"/><rect x=\"8.8\" y=\"8.6\" width=\"6.4\" height=\"4.2\" rx=\".7\"/>","<path d=\"M9.8 8.6V5.4l4.4-2.6v5.8z\" fill=\"coral.M\"/><path d=\"M9.8 8.6V5.4l1.6-.95v4.15z\" fill=\"coral.L\"/><rect x=\"7.6\" y=\"14.6\" width=\"8.8\" height=\"1.4\" fill=\"D\"/><rect x=\"9.2\" y=\"17.2\" width=\"1.5\" height=\"3\" rx=\".75\" fill=\"W\" opacity=\".5\"/>"],
    "fitness":["teal","<rect x=\"2.2\" y=\"8.6\" width=\"3.2\" height=\"6.8\" rx=\"1.2\"/><rect x=\"5\" y=\"6.2\" width=\"3.4\" height=\"11.6\" rx=\"1.4\"/><rect x=\"15.6\" y=\"6.2\" width=\"3.4\" height=\"11.6\" rx=\"1.4\"/><rect x=\"18.6\" y=\"8.6\" width=\"3.2\" height=\"6.8\" rx=\"1.2\"/><rect x=\"8\" y=\"10.8\" width=\"8\" height=\"2.4\" rx=\"1\"/>","<rect x=\"5.9\" y=\"7.6\" width=\"1.2\" height=\"5\" rx=\".6\" fill=\"W\" opacity=\".55\"/><rect x=\"16.5\" y=\"7.6\" width=\"1.2\" height=\"5\" rx=\".6\" fill=\"W\" opacity=\".55\"/>"],
    "baby":["blue","<path d=\"M10.4 2.6h3.2l.9 3.4H9.5z\"/><rect x=\"8.2\" y=\"5.8\" width=\"7.6\" height=\"2.8\" rx=\"1\"/><rect x=\"7.2\" y=\"8.8\" width=\"9.6\" height=\"12.6\" rx=\"3.2\"/>","<path d=\"M7.3 13.4h9.4v4.8a3.2 3.2 0 0 1-3.2 3.2h-3a3.2 3.2 0 0 1-3.2-3.2z\" fill=\"L\"/><path d=\"M13.2 11.2h2M13.2 14.2h2M13.2 17.2h2\" stroke=\"D\" stroke-width=\"1.2\" stroke-linecap=\"round\"/><rect x=\"8.2\" y=\"6.7\" width=\"7.6\" height=\"1\" fill=\"D\"/>"],
    "fuel":["coral","<rect x=\"3.6\" y=\"3.2\" width=\"10.4\" height=\"17\" rx=\"2.2\"/><rect x=\"2.4\" y=\"18.8\" width=\"12.8\" height=\"2.4\" rx=\"1\"/>","<rect x=\"5.6\" y=\"5.4\" width=\"6.4\" height=\"4.6\" rx=\"1\" fill=\"L\"/><path d=\"M14 9h1.5a1.6 1.6 0 0 1 1.6 1.6v6a1.5 1.5 0 0 0 3 0V8.4L17.8 5.8\" stroke=\"D\" stroke-width=\"1.7\" fill=\"none\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><rect x=\"5.6\" y=\"12\" width=\"1.5\" height=\"5\" rx=\".75\" fill=\"W\" opacity=\".5\"/>"],
    "motorbike":["orange","<circle cx=\"5.6\" cy=\"17.4\" r=\"3.2\"/><circle cx=\"18.4\" cy=\"17.4\" r=\"3.2\"/><path d=\"M14.4 4.4h3l2.7 12.2-2.5.6z\"/><rect x=\"13.4\" y=\"3.2\" width=\"5\" height=\"1.9\" rx=\".95\"/><rect x=\"7.6\" y=\"14.2\" width=\"10.6\" height=\"2.6\" rx=\"1.3\"/><path d=\"M2.6 14.8c0-2.8 2.2-4.9 5-4.9h3.6a2 2 0 0 1 2 2.3l-.5 3.1H2.6z\"/>","<rect x=\"4.2\" y=\"8.6\" width=\"6.6\" height=\"1.9\" rx=\".95\" fill=\"D\"/><circle cx=\"5.6\" cy=\"17.4\" r=\"1.3\" fill=\"L\"/><circle cx=\"18.4\" cy=\"17.4\" r=\"1.3\" fill=\"L\"/><circle cx=\"16.9\" cy=\"7.6\" r=\"1\" fill=\"amber.L\"/><rect x=\"4.4\" y=\"11.4\" width=\"4.4\" height=\"1.3\" rx=\".65\" fill=\"W\" opacity=\".5\"/>"],
    "drink":["amber","<rect x=\"4.2\" y=\"6.6\" width=\"11.4\" height=\"14.4\" rx=\"2.2\"/>","<path d=\"M15.6 9.6h1.6a2.6 2.6 0 0 1 2.6 2.6v2.4a2.6 2.6 0 0 1-2.6 2.6h-1.6\" fill=\"none\" stroke=\"D\" stroke-width=\"1.9\"/><path d=\"M3.6 8.8c-.3-2.1 1.2-3.6 3.1-3.3.6-1.4 2.2-2 3.7-1.3 1.3-.9 3.1-.5 3.9.9 1.5 0 2.6 1.4 2 3.7z\" fill=\"W\"/><path d=\"M8 11.4v6.6M11.8 11.4v6.6\" stroke=\"L\" stroke-width=\"1.4\" stroke-linecap=\"round\"/>"],
    "dessert":["pink","<path d=\"M4.4 11.6c0-2 1.4-3.5 3.3-3.6.4-2.2 2.2-3.8 4.3-3.8s3.9 1.6 4.3 3.8c1.9.1 3.3 1.6 3.3 3.6z\"/><path d=\"M5 12.6h14l-1.8 7.4a1.6 1.6 0 0 1-1.6 1.2H8.4a1.6 1.6 0 0 1-1.6-1.2z\"/>","<path d=\"M5 12.6h14l-1.8 7.4a1.6 1.6 0 0 1-1.6 1.2H8.4a1.6 1.6 0 0 1-1.6-1.2z\" fill=\"amber.M\"/><path d=\"M9.4 14.4l.5 5M12 14.4v5M14.6 14.4l-.5 5\" stroke=\"amber.D\" stroke-width=\"1.2\" stroke-linecap=\"round\"/><circle cx=\"12\" cy=\"3.6\" r=\"1.5\" fill=\"coral.M\"/><path d=\"M7.4 10.2c.6-.8 1.4-1.2 2.2-1.2\" stroke=\"W\" stroke-width=\"1.3\" stroke-linecap=\"round\" fill=\"none\" opacity=\".7\"/>"],
    "furniture":["teal","<rect x=\"4.6\" y=\"5.6\" width=\"14.8\" height=\"8.4\" rx=\"2.6\"/><rect x=\"2.4\" y=\"10\" width=\"4.2\" height=\"8.4\" rx=\"1.8\"/><rect x=\"17.4\" y=\"10\" width=\"4.2\" height=\"8.4\" rx=\"1.8\"/><rect x=\"5.4\" y=\"13\" width=\"13.2\" height=\"5.4\" rx=\"1.2\"/><rect x=\"3.6\" y=\"17.6\" width=\"1.8\" height=\"2.8\" rx=\".7\"/><rect x=\"18.6\" y=\"17.6\" width=\"1.8\" height=\"2.8\" rx=\".7\"/>","<path d=\"M12 7v5.4\" stroke=\"D\" stroke-width=\"1.2\" stroke-linecap=\"round\"/><rect x=\"5.4\" y=\"13\" width=\"13.2\" height=\"1.2\" fill=\"D\"/><rect x=\"3.4\" y=\"11.4\" width=\"1.3\" height=\"4.6\" rx=\".65\" fill=\"W\" opacity=\".5\"/>"],
    "piggy":["pink","<path d=\"M3.8 12.6c0-4 3.6-6.8 8.3-6.8 1.2 0 2.3.2 3.3.5l2.8-1.8v3.3a6 6 0 0 1 1.6 2.6h1.4v4.2h-1.5a6.6 6.6 0 0 1-2.4 2.8v2.8h-2.9v-1.7c-.7.1-1.5.2-2.3.2s-1.5-.1-2.2-.2v1.7H7v-2.9c-2-1.3-3.2-3.1-3.2-4.7z\"/>","<rect x=\"9.8\" y=\"7.6\" width=\"4.2\" height=\"1.3\" rx=\".65\" fill=\"D\"/><circle cx=\"16.6\" cy=\"11\" r=\".95\" fill=\"D\"/><circle cx=\"12\" cy=\"3.3\" r=\"1.9\" fill=\"amber.M\"/><circle cx=\"12\" cy=\"3.3\" r=\".8\" fill=\"amber.L\"/><path d=\"M6.4 12.4a3.4 3.4 0 0 1 1.6-2.6\" stroke=\"W\" stroke-width=\"1.4\" stroke-linecap=\"round\" fill=\"none\" opacity=\".6\"/>"],
    "lottery":["green","<rect x=\"2.4\" y=\"5.4\" width=\"19.2\" height=\"13.2\" rx=\"2.4\"/>","<path d=\"M2.4 7.8a2.4 2.4 0 0 1 2.4-2.4h14.4a2.4 2.4 0 0 1 2.4 2.4v1.4H2.4z\" fill=\"D\"/><rect x=\"4.8\" y=\"11.4\" width=\"2.2\" height=\"4.4\" rx=\".7\" fill=\"W\"/><rect x=\"7.9\" y=\"11.4\" width=\"2.2\" height=\"4.4\" rx=\".7\" fill=\"W\"/><rect x=\"11\" y=\"11.4\" width=\"2.2\" height=\"4.4\" rx=\".7\" fill=\"W\"/><rect x=\"14.1\" y=\"11.4\" width=\"2.2\" height=\"4.4\" rx=\".7\" fill=\"W\"/><rect x=\"17.2\" y=\"11.4\" width=\"2.2\" height=\"4.4\" rx=\".7\" fill=\"amber.L\"/>"],
    "music":["purple","<circle cx=\"6.8\" cy=\"17.6\" r=\"3.2\"/><circle cx=\"17\" cy=\"15.6\" r=\"3.2\"/><path d=\"M8.4 17.6V6.2L20.2 3.4v12.2h-1.6V7.4L10 9.4v8.2z\"/>","<path d=\"M10 6.9 18.6 4.8\" stroke=\"L\" stroke-width=\"1.2\" stroke-linecap=\"round\" opacity=\".8\"/><path d=\"M5.2 16.9a1.8 1.8 0 0 1 1.5-1.2\" stroke=\"W\" stroke-width=\"1.3\" stroke-linecap=\"round\" fill=\"none\" opacity=\".7\"/>"],
    "plant":["green","<path d=\"M12 13.4c-.4-3.7-2.8-6.2-6.9-6.5.2 3.8 2.8 6.3 6.9 6.5z\"/><path d=\"M12 13.4c.3-4.7 2.8-8.2 7.2-9.2.4 4.9-2.6 8.6-7.2 9.2z\"/>","<path d=\"M6.4 13h11.2l-1.4 7.1a1.5 1.5 0 0 1-1.5 1.2H9.3a1.5 1.5 0 0 1-1.5-1.2z\" fill=\"orange.M\"/><rect x=\"5.8\" y=\"12.4\" width=\"12.4\" height=\"2.4\" rx=\"1\" fill=\"orange.D\"/><path d=\"M12 13.2c.6-3 2.2-5.4 4.8-6.8M12 13.2c-.6-2-1.9-3.6-4-4.6\" stroke=\"W\" stroke-width=\"1.1\" stroke-linecap=\"round\" fill=\"none\" opacity=\".6\"/>"],
    "parcel":["orange","<path d=\"M3.4 7.8 12 3.8l8.6 4v9.8L12 21.6l-8.6-4z\"/>","<path d=\"M3.6 7.9 12 11.9l8.4-4M12 11.9v9.6\" stroke=\"D\" stroke-width=\"1.2\" fill=\"none\" stroke-linejoin=\"round\"/><path d=\"M7.6 5.8l8.6 4.1v3.2\" stroke=\"L\" stroke-width=\"1.9\" fill=\"none\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>"],
    "laundry":["slate","<rect x=\"4\" y=\"2.8\" width=\"16\" height=\"18.6\" rx=\"3\"/>","<rect x=\"4\" y=\"6.6\" width=\"16\" height=\"1.2\" fill=\"D\"/><circle cx=\"7\" cy=\"4.8\" r=\".85\" fill=\"W\"/><circle cx=\"9.6\" cy=\"4.8\" r=\".85\" fill=\"W\"/><circle cx=\"12\" cy=\"14.2\" r=\"4.8\" fill=\"L\"/><path d=\"M8.2 14.6c1.3-.9 2.5-.9 3.8 0s2.5.9 3.8 0a3.8 3.8 0 0 1-7.6 0z\" fill=\"blue.M\"/>"],
    "receipt":["teal","<path d=\"M5 2.8h14v18.6l-2.3-1.5-2.4 1.5-2.3-1.5-2.3 1.5-2.4-1.5L5 21.4z\"/>","<path d=\"M8 7h8M8 10h8M8 13h4.6\" stroke=\"W\" stroke-width=\"1.5\" stroke-linecap=\"round\" opacity=\".75\"/><path d=\"M13.6 16.4H16\" stroke=\"D\" stroke-width=\"1.7\" stroke-linecap=\"round\"/>"],
    "electronics":["blue","<rect x=\"2.4\" y=\"3.8\" width=\"15.2\" height=\"10.8\" rx=\"1.8\"/><rect x=\"8.4\" y=\"14.2\" width=\"3.2\" height=\"3.6\" rx=\".6\"/><rect x=\"5.6\" y=\"17.6\" width=\"8.8\" height=\"2\" rx=\"1\"/>","<rect x=\"3.9\" y=\"5.3\" width=\"12.2\" height=\"7.8\" rx=\".8\" fill=\"L\"/><rect x=\"14.6\" y=\"8.6\" width=\"7\" height=\"12.2\" rx=\"1.7\" fill=\"slate.D\"/><rect x=\"14.6\" y=\"8.2\" width=\"7\" height=\"12.2\" rx=\"1.7\" fill=\"slate.M\"/><rect x=\"15.7\" y=\"9.8\" width=\"4.8\" height=\"8\" rx=\".7\" fill=\"slate.L\"/><path d=\"M5.6 10.8l2.2-2 1.8 1.4 2.8-2.4\" stroke=\"M\" stroke-width=\"1.3\" fill=\"none\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>"],
    "appliance":["teal","<rect x=\"5.4\" y=\"2.4\" width=\"13.2\" height=\"19.2\" rx=\"2.6\"/>","<rect x=\"5.4\" y=\"9.4\" width=\"13.2\" height=\"1.2\" fill=\"D\"/><rect x=\"7.6\" y=\"4.8\" width=\"1.5\" height=\"3\" rx=\".75\" fill=\"W\"/><rect x=\"7.6\" y=\"12.2\" width=\"1.5\" height=\"5.2\" rx=\".75\" fill=\"W\"/><rect x=\"14.4\" y=\"4.4\" width=\"2.2\" height=\"1.2\" rx=\".6\" fill=\"L\" opacity=\".8\"/>"],
    "camera":["slate","<path d=\"M8 7.2l1.5-2.6h5l1.5 2.6z\"/><rect x=\"2.4\" y=\"6.8\" width=\"19.2\" height=\"13.4\" rx=\"2.8\"/>","<circle cx=\"12\" cy=\"13.5\" r=\"4.7\" fill=\"D\"/><circle cx=\"12\" cy=\"13.5\" r=\"3.2\" fill=\"blue.M\"/><circle cx=\"10.9\" cy=\"12.4\" r=\"1\" fill=\"W\" opacity=\".85\"/><rect x=\"16.8\" y=\"8.8\" width=\"2.8\" height=\"1.5\" rx=\".75\" fill=\"amber.L\"/><rect x=\"4.4\" y=\"8.8\" width=\"2.4\" height=\"1.5\" rx=\".75\" fill=\"L\"/>"],
    "cooking":["coral","<rect x=\"10.8\" y=\"2.8\" width=\"2.4\" height=\"2.6\" rx=\"1\"/><path d=\"M3.6 9.6c0-2.6 3.8-4.5 8.4-4.5s8.4 1.9 8.4 4.5z\"/><path d=\"M4.6 10.6h14.8v7.2a3 3 0 0 1-3 3H7.6a3 3 0 0 1-3-3z\"/>","<rect x=\"1.6\" y=\"11.8\" width=\"3.4\" height=\"1.7\" rx=\".85\" fill=\"D\"/><rect x=\"19\" y=\"11.8\" width=\"3.4\" height=\"1.7\" rx=\".85\" fill=\"D\"/><rect x=\"4.6\" y=\"10.6\" width=\"14.8\" height=\"1.2\" fill=\"D\"/><rect x=\"6.6\" y=\"13.2\" width=\"1.5\" height=\"5\" rx=\".75\" fill=\"W\" opacity=\".5\"/><path d=\"M6.4 8.4c1.4-1 3.2-1.5 5.6-1.6\" stroke=\"W\" stroke-width=\"1.2\" stroke-linecap=\"round\" fill=\"none\" opacity=\".6\"/>"],
    "jewelry":["amber","<path fill-rule=\"evenodd\" d=\"M12 8.8a6.2 6.2 0 1 1 0 12.4 6.2 6.2 0 0 1 0-12.4zm0 2.5a3.7 3.7 0 1 0 0 7.4 3.7 3.7 0 0 0 0-7.4z\"/>","<path d=\"M8.8 3h6.4l2.2 2.8L12 10.6 6.6 5.8z\" fill=\"teal.M\"/><path d=\"M6.6 5.8h10.8L12 10.6z\" fill=\"teal.D\" opacity=\".55\"/><path d=\"M8.8 3h3.2L10.6 5.8H6.6z\" fill=\"teal.L\"/><path d=\"M7.4 16.4a4.8 4.8 0 0 1 1.6-4.4\" stroke=\"W\" stroke-width=\"1.2\" stroke-linecap=\"round\" fill=\"none\" opacity=\".6\"/>"],
    "watch":["purple","<rect x=\"8.4\" y=\"2.4\" width=\"7.2\" height=\"19.2\" rx=\"2\"/><circle cx=\"12\" cy=\"12\" r=\"6.4\"/>","<circle cx=\"12\" cy=\"12\" r=\"4.7\" fill=\"L\"/><path d=\"M12 9.2V12l1.9 1.3\" stroke=\"D\" stroke-width=\"1.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\" fill=\"none\"/><rect x=\"18.1\" y=\"10.9\" width=\"1.6\" height=\"2.2\" rx=\".6\" fill=\"D\"/>"],
    "art":["orange","<path d=\"M12 3a9 9 0 0 0 0 18c1.4 0 2.1-1 1.7-2.1-.5-1.3.4-2.5 1.8-2.5H17a4 4 0 0 0 4-4C21 6.7 17 3 12 3z\"/>","<circle cx=\"7.2\" cy=\"11\" r=\"1.5\" fill=\"coral.M\"/><circle cx=\"9.4\" cy=\"7\" r=\"1.5\" fill=\"blue.M\"/><circle cx=\"14\" cy=\"6.4\" r=\"1.5\" fill=\"green.M\"/><circle cx=\"17.4\" cy=\"9.6\" r=\"1.5\" fill=\"purple.M\"/><circle cx=\"8.6\" cy=\"15.6\" r=\"1.7\" fill=\"D\"/>"],
    "bicycle":["green","<path fill-rule=\"evenodd\" d=\"M6 12a4.4 4.4 0 1 1 0 8.8A4.4 4.4 0 0 1 6 12zm0 2.3a2.1 2.1 0 1 0 0 4.2 2.1 2.1 0 0 0 0-4.2z\"/><path fill-rule=\"evenodd\" d=\"M18 12a4.4 4.4 0 1 1 0 8.8 4.4 4.4 0 0 1 0-8.8zm0 2.3a2.1 2.1 0 1 0 0 4.2 2.1 2.1 0 0 0 0-4.2z\"/>","<path d=\"M6 16.4 9.8 9h6.4L18 16.4M9.8 9l3 7.4H6M15.4 6.2h2.6l-1.8 2.8M8.4 6.8h3\" stroke=\"D\" stroke-width=\"1.7\" fill=\"none\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><circle cx=\"12.8\" cy=\"16.4\" r=\"1.1\" fill=\"amber.M\"/>"],
    "ads":["pink","<path d=\"M4 9.4h3.8L17.4 4.4v15.2L7.8 14.6H4a1.4 1.4 0 0 1-1.4-1.4v-2.4A1.4 1.4 0 0 1 4 9.4z\"/><rect x=\"5.6\" y=\"14\" width=\"3.2\" height=\"6\" rx=\"1.2\"/>","<rect x=\"7\" y=\"9.4\" width=\"1.3\" height=\"5.2\" fill=\"D\"/><path d=\"M19.6 9a3.8 3.8 0 0 1 0 6\" stroke=\"amber.M\" stroke-width=\"1.7\" stroke-linecap=\"round\" fill=\"none\"/><path d=\"M10 9.6l5.6-2.9\" stroke=\"W\" stroke-width=\"1.3\" stroke-linecap=\"round\" opacity=\".55\"/>"],
    "other":["slate","<rect x=\"3\" y=\"3\" width=\"18\" height=\"18\" rx=\"5.2\"/>","<circle cx=\"8\" cy=\"12\" r=\"1.5\" fill=\"W\"/><circle cx=\"12\" cy=\"12\" r=\"1.5\" fill=\"W\"/><circle cx=\"16\" cy=\"12\" r=\"1.5\" fill=\"W\"/>"],
    "target":["coral","<circle cx=\"12\" cy=\"12\" r=\"9\"/>","<circle cx=\"12\" cy=\"12\" r=\"6.2\" fill=\"L\"/><circle cx=\"12\" cy=\"12\" r=\"3.4\" fill=\"M\"/><circle cx=\"12\" cy=\"12\" r=\"1.2\" fill=\"W\"/>"],
    "budget":["teal","<circle cx=\"12\" cy=\"12\" r=\"8.8\"/>","<path d=\"M12 12V3.2A8.8 8.8 0 0 1 20.8 12z\" fill=\"L\"/><circle cx=\"12\" cy=\"12\" r=\"1.3\" fill=\"W\"/>"],
    "recurring":["purple","<rect x=\"3\" y=\"3\" width=\"18\" height=\"18\" rx=\"5.2\"/>","<path d=\"M7.6 10.4a4.6 4.6 0 0 1 8.2-1.8M16.4 13.6a4.6 4.6 0 0 1-8.2 1.8\" stroke=\"W\" stroke-width=\"1.8\" fill=\"none\" stroke-linecap=\"round\"/><path d=\"M16.2 5.8v3h-3M7.8 18.2v-3h3\" stroke=\"W\" stroke-width=\"1.8\" fill=\"none\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>"],
    "calendar":["coral","<rect x=\"3.5\" y=\"5\" width=\"17\" height=\"15.5\" rx=\"3\"/>","<path d=\"M3.5 8a3 3 0 0 1 3-3h11a3 3 0 0 1 3 3v1.6h-17z\" fill=\"D\"/><rect x=\"7.2\" y=\"3\" width=\"2\" height=\"4.4\" rx=\"1\" fill=\"slate.D\"/><rect x=\"14.8\" y=\"3\" width=\"2\" height=\"4.4\" rx=\"1\" fill=\"slate.D\"/><g fill=\"L\"><rect x=\"6.5\" y=\"12\" width=\"2.6\" height=\"2.4\" rx=\".6\"/><rect x=\"10.7\" y=\"12\" width=\"2.6\" height=\"2.4\" rx=\".6\"/><rect x=\"14.9\" y=\"12\" width=\"2.6\" height=\"2.4\" rx=\".6\"/><rect x=\"6.5\" y=\"15.8\" width=\"2.6\" height=\"2.4\" rx=\".6\"/><rect x=\"10.7\" y=\"15.8\" width=\"2.6\" height=\"2.4\" rx=\".6\"/></g>"],
    "review":["green","<rect x=\"3.5\" y=\"5\" width=\"17\" height=\"15.5\" rx=\"3\"/>","<path d=\"M3.5 8a3 3 0 0 1 3-3h11a3 3 0 0 1 3 3v1.6h-17z\" fill=\"D\"/><rect x=\"7.2\" y=\"3\" width=\"2\" height=\"4.4\" rx=\"1\" fill=\"slate.D\"/><rect x=\"14.8\" y=\"3\" width=\"2\" height=\"4.4\" rx=\"1\" fill=\"slate.D\"/><path d=\"m8.6 14.6 2.3 2.2 4.6-4.6\" stroke=\"W\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" fill=\"none\"/>"],
    "star":["amber","<path d=\"M12 2.8l2.75 5.6 6.1.9-4.4 4.3 1 6.1L12 16.8l-5.45 2.9 1-6.1-4.4-4.3 6.1-.9z\"/>","<path d=\"M10.2 8.6 8.4 8.9\" stroke=\"W\" stroke-width=\"1.3\" stroke-linecap=\"round\" opacity=\".75\"/>"],
    "layers":["blue","<rect x=\"6\" y=\"3.5\" width=\"15\" height=\"10\" rx=\"2.2\"/><rect x=\"3\" y=\"8.5\" width=\"15.5\" height=\"11.5\" rx=\"2.4\"/>","<rect x=\"3\" y=\"11.4\" width=\"15.5\" height=\"2.2\" fill=\"D\"/><rect x=\"5.4\" y=\"15.8\" width=\"4\" height=\"2\" rx=\".6\" fill=\"L\"/>"],
    "installment":["purple","<rect x=\"3\" y=\"3\" width=\"18\" height=\"18\" rx=\"5.2\"/>","<rect x=\"6.2\" y=\"10.5\" width=\"3.2\" height=\"6.5\" rx=\"1\" fill=\"W\"/><rect x=\"10.4\" y=\"10.5\" width=\"3.2\" height=\"6.5\" rx=\"1\" fill=\"W\" opacity=\".7\"/><rect x=\"14.6\" y=\"10.5\" width=\"3.2\" height=\"6.5\" rx=\"1\" fill=\"L\" opacity=\".55\"/><rect x=\"6.2\" y=\"6.4\" width=\"11.6\" height=\"2\" rx=\"1\" fill=\"L\"/>"],
    "split":["orange","<path d=\"M5 3h14v17.6l-2.3-1.5-2.3 1.5-2.4-1.5-2.3 1.5-2.4-1.5L5 20.6z\"/>","<path d=\"M8 7.5h8M8 10.5h8M8 13.5h5\" stroke=\"L\" stroke-width=\"1.4\" stroke-linecap=\"round\"/><path d=\"M12 3v16.5\" stroke=\"W\" stroke-width=\"1.2\" stroke-dasharray=\"1.5 1.5\" opacity=\".85\"/>"],
    "people":["teal","<circle cx=\"16.4\" cy=\"8.6\" r=\"3\"/><path d=\"M11.4 19.5a5 5 0 0 1 10 0v.5h-10z\"/><circle cx=\"9\" cy=\"8\" r=\"3.6\"/><path d=\"M2.5 19.5a6.5 6.5 0 0 1 13 0v.6h-13z\"/>",""],
    "sparkle":["purple","<path d=\"M10 3c.6 3.9 2.6 5.9 6.5 6.5-3.9.6-5.9 2.6-6.5 6.5-.6-3.9-2.6-5.9-6.5-6.5C7.4 8.9 9.4 6.9 10 3z\"/><path d=\"M17.5 13.5c.3 2 1.3 3 3.3 3.3-2 .3-3 1.3-3.3 3.3-.3-2-1.3-3-3.3-3.3 2-.3 3-1.3 3.3-3.3z\"/>",""],
    "chat":["blue","<path d=\"M6.5 4h11A2.5 2.5 0 0 1 20 6.5v8a2.5 2.5 0 0 1-2.5 2.5h-7l-4.2 3.3a.8.8 0 0 1-1.3-.6V17A2.5 2.5 0 0 1 4 14.5v-8A2.5 2.5 0 0 1 6.5 4z\"/>","<circle cx=\"8.5\" cy=\"10.5\" r=\"1.25\" fill=\"W\"/><circle cx=\"12\" cy=\"10.5\" r=\"1.25\" fill=\"W\"/><circle cx=\"15.5\" cy=\"10.5\" r=\"1.25\" fill=\"W\"/>"],
    "compass":["teal","<circle cx=\"12\" cy=\"12\" r=\"9\"/>","<circle cx=\"12\" cy=\"12\" r=\"6.6\" fill=\"L\"/><path d=\"M14.8 9.2 13 13l-3.8 1.8L11 11z\" fill=\"coral.M\"/><path d=\"M13 13l-3.8 1.8L11 11z\" fill=\"slate.M\"/><circle cx=\"12\" cy=\"12\" r=\".9\" fill=\"W\"/>"],
    "flask":["purple","<path d=\"M9 3.5h6v4.9l4.6 8.4A2.5 2.5 0 0 1 17.4 20.5H6.6a2.5 2.5 0 0 1-2.2-3.7L9 8.4z\"/>","<path d=\"M6.6 14.6h10.8l1.4 2.6a1.5 1.5 0 0 1-1.3 2.2H6.5a1.5 1.5 0 0 1-1.3-2.2z\" fill=\"L\"/><rect x=\"8\" y=\"2.6\" width=\"8\" height=\"1.9\" rx=\".95\" fill=\"D\"/><circle cx=\"10.4\" cy=\"17\" r=\".9\" fill=\"W\"/><circle cx=\"13.6\" cy=\"16.4\" r=\".6\" fill=\"W\"/>"],
    "summary":["blue","<rect x=\"5\" y=\"3\" width=\"14\" height=\"18\" rx=\"2.6\"/>","<rect x=\"7.6\" y=\"13\" width=\"2\" height=\"4.5\" rx=\".6\" fill=\"L\"/><rect x=\"11\" y=\"10.5\" width=\"2\" height=\"7\" rx=\".6\" fill=\"L\"/><rect x=\"14.4\" y=\"8\" width=\"2\" height=\"9.5\" rx=\".6\" fill=\"W\"/><rect x=\"7.6\" y=\"6\" width=\"5\" height=\"1.4\" rx=\".7\" fill=\"L\"/>"],
    "memory":["pink","<path d=\"M6 4.5A1.5 1.5 0 0 1 7.5 3h9A1.5 1.5 0 0 1 18 4.5V20.6l-6-3.8-6 3.8z\"/>","<path d=\"m12 6.6 1.1 2.2 2.4.35-1.75 1.7.4 2.4-2.15-1.13-2.15 1.13.4-2.4-1.75-1.7 2.4-.35z\" fill=\"W\"/>"],
    "bell":["amber","<path d=\"M12 3a6 6 0 0 1 6 6v3.6l1.6 2.9a1 1 0 0 1-.9 1.5H5.3a1 1 0 0 1-.9-1.5L6 12.6V9a6 6 0 0 1 6-6z\"/><circle cx=\"12\" cy=\"19\" r=\"2.1\"/>","<path d=\"M9 8.4a3 3 0 0 1 2-2.3\" stroke=\"W\" stroke-width=\"1.4\" stroke-linecap=\"round\" opacity=\".75\" fill=\"none\"/>"],
    "clipboard":["slate","<rect x=\"4.5\" y=\"4\" width=\"15\" height=\"17\" rx=\"2.4\"/>","<rect x=\"8.5\" y=\"2.6\" width=\"7\" height=\"3.6\" rx=\"1.2\" fill=\"D\"/><path d=\"M8 10.5h8M8 13.5h8M8 16.5h5\" stroke=\"L\" stroke-width=\"1.4\" stroke-linecap=\"round\"/>"],
    "clock":["blue","<circle cx=\"12\" cy=\"12\" r=\"9\"/>","<circle cx=\"12\" cy=\"12\" r=\"6.6\" fill=\"L\"/><path d=\"M12 8v4.3l2.8 1.8\" stroke=\"D\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" fill=\"none\"/>"],
    "wrench":["slate","<path d=\"M14.6 3.2a5 5 0 0 0-5.2 6.7l-5.8 5.8a2.1 2.1 0 0 0 3 3l5.8-5.8a5 5 0 0 0 6.7-5.2l-3 3-2.6-.5-.5-2.6z\"/>","<circle cx=\"5.9\" cy=\"17.2\" r=\"1\" fill=\"W\"/>"],
    "database":["teal","<path d=\"M4.5 6.5C4.5 4.6 7.9 3 12 3s7.5 1.6 7.5 3.5v11c0 1.9-3.4 3.5-7.5 3.5s-7.5-1.6-7.5-3.5z\"/>","<ellipse cx=\"12\" cy=\"6.5\" rx=\"7.5\" ry=\"3.4\" fill=\"L\"/><path d=\"M4.5 12c0 1.9 3.4 3.5 7.5 3.5s7.5-1.6 7.5-3.5\" stroke=\"D\" stroke-width=\"1.2\" fill=\"none\"/>"],
    "cloud":["blue","<path d=\"M7 19.5a4.5 4.5 0 0 1-.7-8.9A6 6 0 0 1 17.8 9a5.2 5.2 0 0 1-.3 10.5z\"/>","<path d=\"M12 16.5v-5.5M9.6 13.2 12 10.8l2.4 2.4\" stroke=\"W\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" fill=\"none\"/>"],
    "cloudok":["green","<path d=\"M7 19.5a4.5 4.5 0 0 1-.7-8.9A6 6 0 0 1 17.8 9a5.2 5.2 0 0 1-.3 10.5z\"/>","<path d=\"m9.3 14.2 2 2 3.6-3.8\" stroke=\"W\" stroke-width=\"1.9\" stroke-linecap=\"round\" stroke-linejoin=\"round\" fill=\"none\"/>"],
    "import":["green","<path d=\"M10.4 3h3.2v5.4h3L12 13 7.4 8.4h3z\"/><path d=\"M3.5 13.2h4.2l1.8 2.5h5l1.8-2.5h4.2v5a2.5 2.5 0 0 1-2.5 2.5h-12a2.5 2.5 0 0 1-2.5-2.5z\"/>",""],
    "sheet":["green","<path d=\"M6 3h8.5L19 7.5V19a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z\"/>","<path d=\"M14.5 3v3a1.5 1.5 0 0 0 1.5 1.5h3z\" fill=\"D\"/><path d=\"M7 11h10M7 14h10M7 17h10M11 11v6\" stroke=\"L\" stroke-width=\"1.2\"/>"],
    "shortcut":["purple","<rect x=\"3\" y=\"3\" width=\"18\" height=\"18\" rx=\"5.2\"/>","<path d=\"M13 5.8 7.8 12.6h3.8l-1 5.6 5.4-7h-3.9z\" fill=\"W\"/>"],
    "envelope":["blue","<rect x=\"3\" y=\"5.5\" width=\"18\" height=\"13.5\" rx=\"2.6\"/>","<path d=\"m4 7.2 8 5.8 8-5.8\" stroke=\"L\" stroke-width=\"1.7\" fill=\"none\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>"],
    "lock":["blue","<rect x=\"4.5\" y=\"10\" width=\"15\" height=\"11\" rx=\"2.8\"/>","<path d=\"M8 10V7.6a4 4 0 0 1 8 0V10\" stroke=\"slate.D\" stroke-width=\"2\" fill=\"none\"/><circle cx=\"12\" cy=\"14.6\" r=\"1.6\" fill=\"W\"/><rect x=\"11.3\" y=\"15\" width=\"1.4\" height=\"3\" rx=\".7\" fill=\"W\"/>"],
    "key":["amber","<circle cx=\"8.4\" cy=\"12\" r=\"5.4\"/><path d=\"M12.6 10.5h8.4v3h-1.9v2.6h-2.8v-2.6h-3.7z\"/>","<circle cx=\"8.4\" cy=\"12\" r=\"2\" fill=\"L\"/><path d=\"M14 11.3h5.6\" stroke=\"W\" stroke-width=\"1\" stroke-linecap=\"round\" opacity=\".6\"/>"],
    "faceid":["teal","<rect x=\"3\" y=\"3\" width=\"18\" height=\"18\" rx=\"5.2\"/>","<path d=\"M8 7.5H7a.5.5 0 0 0-.5.5v1M16 7.5h1a.5.5 0 0 1 .5.5v1M8 16.5H7a.5.5 0 0 1-.5-.5v-1M16 16.5h1a.5.5 0 0 0 .5-.5v-1\" stroke=\"W\" stroke-width=\"1.5\" stroke-linecap=\"round\" fill=\"none\"/><path d=\"M9.6 10.2v.8M14.4 10.2v.8M12 10.2v2.4h-.8M9.8 14a3.2 3.2 0 0 0 4.4 0\" stroke=\"W\" stroke-width=\"1.5\" stroke-linecap=\"round\" fill=\"none\"/>"],
    "moon":["purple","<path d=\"M19.8 14.6A8.2 8.2 0 1 1 9.4 4.2a6.4 6.4 0 0 0 10.4 10.4z\"/>","<circle cx=\"9\" cy=\"13\" r=\"1.2\" fill=\"L\"/><circle cx=\"12.6\" cy=\"16.6\" r=\".8\" fill=\"L\"/>"],
    "tag":["orange","<path d=\"M3.5 5A1.5 1.5 0 0 1 5 3.5h6.4a1.5 1.5 0 0 1 1.1.4l8.1 8.1a1.5 1.5 0 0 1 0 2.1l-6.4 6.4a1.5 1.5 0 0 1-2.1 0L4 12.5a1.5 1.5 0 0 1-.5-1.1z\"/>","<circle cx=\"8\" cy=\"8\" r=\"1.7\" fill=\"W\"/>"],
    "store":["pink","<rect x=\"4.5\" y=\"10\" width=\"15\" height=\"10.5\" rx=\"1.6\"/><path d=\"M3.5 5.5 5 3h14l1.5 2.5v2a2.4 2.4 0 0 1-4.3 1.5 2.4 2.4 0 0 1-4.2 0 2.4 2.4 0 0 1-4.2 0A2.4 2.4 0 0 1 3.5 7.5z\"/>","<rect x=\"10\" y=\"14\" width=\"4\" height=\"6.5\" rx=\".8\" fill=\"D\"/><rect x=\"6.2\" y=\"13\" width=\"2.6\" height=\"2.6\" rx=\".5\" fill=\"L\"/><rect x=\"15.2\" y=\"13\" width=\"2.6\" height=\"2.6\" rx=\".5\" fill=\"L\"/>"],
    "qr":["slate","<rect x=\"3\" y=\"3\" width=\"18\" height=\"18\" rx=\"5.2\"/>","<g fill=\"W\"><rect x=\"6\" y=\"6\" width=\"4.5\" height=\"4.5\" rx=\"1\"/><rect x=\"13.5\" y=\"6\" width=\"4.5\" height=\"4.5\" rx=\"1\"/><rect x=\"6\" y=\"13.5\" width=\"4.5\" height=\"4.5\" rx=\"1\"/><rect x=\"13.5\" y=\"13.5\" width=\"2\" height=\"2\" rx=\".4\"/><rect x=\"16\" y=\"16\" width=\"2\" height=\"2\" rx=\".4\"/></g>"],
    "lifebuoy":["coral","<path fill-rule=\"evenodd\" d=\"M12 3.2a8.8 8.8 0 1 1 0 17.6 8.8 8.8 0 0 1 0-17.6zm0 4.6a4.2 4.2 0 1 0 0 8.4 4.2 4.2 0 0 0 0-8.4z\"/>","<g fill=\"W\"><path d=\"M9.2 3.7a8.8 8.8 0 0 1 5.6 0l-1.4 4.3a4.2 4.2 0 0 0-2.8 0z\"/><path d=\"M9.2 3.7a8.8 8.8 0 0 1 5.6 0l-1.4 4.3a4.2 4.2 0 0 0-2.8 0z\" transform=\"rotate(90 12 12)\"/><path d=\"M9.2 3.7a8.8 8.8 0 0 1 5.6 0l-1.4 4.3a4.2 4.2 0 0 0-2.8 0z\" transform=\"rotate(180 12 12)\"/><path d=\"M9.2 3.7a8.8 8.8 0 0 1 5.6 0l-1.4 4.3a4.2 4.2 0 0 0-2.8 0z\" transform=\"rotate(270 12 12)\"/></g>"],
    "user":["slate","<circle cx=\"12\" cy=\"8\" r=\"4\"/><path d=\"M4 20a8 8 0 0 1 16 0v.5H4z\"/>",""],
    "success":["green","<circle cx=\"12\" cy=\"12\" r=\"9\"/>","<path d=\"m7.8 12.2 2.8 2.8 5.6-5.8\" stroke=\"W\" stroke-width=\"2.3\" stroke-linecap=\"round\" stroke-linejoin=\"round\" fill=\"none\"/>"],
    "warn":["amber","<path d=\"M10.3 3.9a2 2 0 0 1 3.4 0l7.6 13.2a2 2 0 0 1-1.7 3H4.4a2 2 0 0 1-1.7-3z\"/>","<path d=\"M12 9v4.6\" stroke=\"W\" stroke-width=\"2.2\" stroke-linecap=\"round\"/><circle cx=\"12\" cy=\"16.6\" r=\"1.25\" fill=\"W\"/>"],
    "danger":["coral","<circle cx=\"12\" cy=\"12\" r=\"9\"/>","<path d=\"M12 7.5v5.5\" stroke=\"W\" stroke-width=\"2.3\" stroke-linecap=\"round\"/><circle cx=\"12\" cy=\"16.3\" r=\"1.3\" fill=\"W\"/>"],
    "search":["slate","<circle cx=\"10.5\" cy=\"10.5\" r=\"7\"/><rect x=\"15\" y=\"14.2\" width=\"3.4\" height=\"7.5\" rx=\"1.7\" transform=\"rotate(-45 16.7 18)\"/>","<circle cx=\"10.5\" cy=\"10.5\" r=\"4.6\" fill=\"L\"/><path d=\"M8.2 9a2.6 2.6 0 0 1 2-1.8\" stroke=\"W\" stroke-width=\"1.4\" stroke-linecap=\"round\" fill=\"none\"/>"],
    "loan":["amber","<rect x=\"3\" y=\"5\" width=\"18\" height=\"14\" rx=\"3\"/>","<circle cx=\"12\" cy=\"12\" r=\"3.9\" fill=\"L\"/><path d=\"M11 10.1h1.4a.9.9 0 0 1 0 1.8H11zM11 11.9h1.6a.95.95 0 0 1 0 1.9H11zM11 10.1v3.7\" stroke=\"D\" stroke-width=\".95\" fill=\"none\"/><path d=\"M5.6 8h2M16.4 16h2\" stroke=\"W\" stroke-width=\"1.4\" stroke-linecap=\"round\"/>"],
    "trash":["coral","<path d=\"M6 7.5h12l-1 11.7a2 2 0 0 1-2 1.8H9a2 2 0 0 1-2-1.8z\"/><rect x=\"4\" y=\"5\" width=\"16\" height=\"3\" rx=\"1.2\"/>","<rect x=\"9.5\" y=\"3\" width=\"5\" height=\"2.6\" rx=\"1\" fill=\"D\"/><path d=\"M10 11v6.5M14 11v6.5\" stroke=\"L\" stroke-width=\"1.5\" stroke-linecap=\"round\"/>"],
    "copy":["slate","<rect x=\"3.5\" y=\"3.5\" width=\"12\" height=\"12\" rx=\"3\"/><rect x=\"8.5\" y=\"8.5\" width=\"12\" height=\"12\" rx=\"3\"/>",""],
    "sliders":["slate","<rect x=\"3\" y=\"3\" width=\"18\" height=\"18\" rx=\"5.2\"/>","<path d=\"M7.5 9h9M7.5 15h9\" stroke=\"L\" stroke-width=\"1.6\" stroke-linecap=\"round\"/><circle cx=\"10\" cy=\"9\" r=\"2\" fill=\"W\"/><circle cx=\"14.5\" cy=\"15\" r=\"2\" fill=\"W\"/>"]}
  const GL = {"inbox":"<path opacity=\".32\" d=\"M4 13.5 6.2 6a2 2 0 0 1 1.9-1.5h7.8A2 2 0 0 1 17.8 6l2.2 7.5V18a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z\"/><path d=\"M4 13.5h4.6l1.4 2.5h4l1.4-2.5H20V18a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z\"/>",
    "wifiOff":"<path d=\"M2.5 9a14 14 0 0 1 5-3M11 5.2A14 14 0 0 1 21.5 9M5.5 12.5a9.5 9.5 0 0 1 4-2.2M14.5 10.4a9.5 9.5 0 0 1 4 2.1M9 16a4.5 4.5 0 0 1 6 0M4 4l16 16\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.9\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><circle cx=\"12\" cy=\"19.2\" r=\"1.4\"/>",
    "mail":"<rect opacity=\".32\" x=\"3\" y=\"5\" width=\"18\" height=\"14\" rx=\"3\"/><path d=\"M4.5 7.5 12 13l7.5-5.5\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.9\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
    "key":"<circle opacity=\".32\" cx=\"8\" cy=\"15\" r=\"5\"/><circle cx=\"8\" cy=\"15\" r=\"2\"/><path d=\"M11.5 11.5 20 3M16.5 6.5l2.5 2.5M14.5 8.5l2 2\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
    "shield":"<path opacity=\".32\" d=\"M12 3 19.5 6v5.5c0 4.6-3.2 8.2-7.5 9.5-4.3-1.3-7.5-4.9-7.5-9.5V6z\"/><path d=\"M8.5 12l2.5 2.5 4.5-5\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.1\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
    "home":"<path opacity=\".32\" d=\"M4 10.4 12 4l8 6.4V19a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 19z\"/><rect x=\"9.6\" y=\"13.2\" width=\"4.8\" height=\"7.3\" rx=\"1.2\"/>",
    "list":"<rect opacity=\".32\" x=\"3.5\" y=\"4\" width=\"17\" height=\"16\" rx=\"4\"/><path d=\"M8 9h8M8 12h8M8 15h5\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.9\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
    "wallet":"<rect opacity=\".32\" x=\"3\" y=\"5.5\" width=\"18\" height=\"14\" rx=\"3.5\"/><rect x=\"13.5\" y=\"10.5\" width=\"7.5\" height=\"5\" rx=\"2.5\"/>",
    "chart":"<rect opacity=\".32\" x=\"3.5\" y=\"3.5\" width=\"17\" height=\"17\" rx=\"4\"/><rect x=\"7\" y=\"12\" width=\"2.4\" height=\"5\" rx=\"1.2\"/><rect x=\"10.8\" y=\"8\" width=\"2.4\" height=\"9\" rx=\"1.2\"/><rect x=\"14.6\" y=\"10\" width=\"2.4\" height=\"7\" rx=\"1.2\"/>",
    "menu":"<rect opacity=\".32\" x=\"3.5\" y=\"3.5\" width=\"7.5\" height=\"7.5\" rx=\"2.2\"/><rect x=\"13\" y=\"3.5\" width=\"7.5\" height=\"7.5\" rx=\"2.2\"/><rect x=\"3.5\" y=\"13\" width=\"7.5\" height=\"7.5\" rx=\"2.2\"/><rect opacity=\".32\" x=\"13\" y=\"13\" width=\"7.5\" height=\"7.5\" rx=\"2.2\"/>",
    "plus":"<path d=\"M12 5v14M5 12h14\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
    "x":"<path d=\"M6.5 6.5l11 11M17.5 6.5l-11 11\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.1\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
    "check":"<path d=\"M5 12.5l4.5 4.5L19 7.5\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
    "chevR":"<path d=\"M9.5 6l6 6-6 6\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
    "chevL":"<path d=\"M14.5 6l-6 6 6 6\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
    "chevD":"<path d=\"M6 9.5l6 6 6-6\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
    "chevU":"<path d=\"M6 14.5l6-6 6 6\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
    "up":"<path d=\"M12 19V5M6 11l6-6 6 6\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
    "down":"<path d=\"M12 5v14M6 13l6 6 6-6\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
    "swap":"<path d=\"M7 4v16M3.5 16.5 7 20l3.5-3.5M17 20V4M13.5 7.5 17 4l3.5 3.5\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
    "search":"<circle opacity=\".32\" cx=\"10.5\" cy=\"10.5\" r=\"6.5\"/><path d=\"M15.5 15.5 20 20\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><circle cx=\"10.5\" cy=\"10.5\" r=\"6.5\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\"/>",
    "eye":"<path opacity=\".32\" d=\"M2.5 12C5 7.6 8.3 5.5 12 5.5s7 2.1 9.5 6.5c-2.5 4.4-5.8 6.5-9.5 6.5S5 16.4 2.5 12z\"/><circle cx=\"12\" cy=\"12\" r=\"3.2\"/>",
    "eyeOff":"<path opacity=\".32\" d=\"M2.5 12C5 7.6 8.3 5.5 12 5.5s7 2.1 9.5 6.5c-2.5 4.4-5.8 6.5-9.5 6.5S5 16.4 2.5 12z\"/><path d=\"M4 4l16 16\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
    "bell":"<path opacity=\".32\" d=\"M12 3a6 6 0 0 1 6 6v3.6l1.6 2.9a1 1 0 0 1-.9 1.5H5.3a1 1 0 0 1-.9-1.5L6 12.6V9a6 6 0 0 1 6-6z\"/><path fill-rule=\"evenodd\" d=\"M12 3a6 6 0 0 1 6 6v3.6l1.6 2.9a1 1 0 0 1-.9 1.5H5.3a1 1 0 0 1-.9-1.5L6 12.6V9a6 6 0 0 1 6-6zm0 1.9A4.1 4.1 0 0 0 7.9 9v4.1l-1.2 2.1h10.6l-1.2-2.1V9A4.1 4.1 0 0 0 12 4.9z\"/><circle cx=\"12\" cy=\"19.6\" r=\"1.9\"/>",
    "bolt":"<path opacity=\".32\" d=\"M14 2.5 5 13.5h6l-1 8 9-11.5h-6z\"/><path d=\"M14 2.5 5 13.5h6L14 2.5z\"/>",
    "dots":"<circle cx=\"6\" cy=\"12\" r=\"1.8\"/><circle cx=\"12\" cy=\"12\" r=\"1.8\"/><circle cx=\"18\" cy=\"12\" r=\"1.8\"/>",
    "edit":"<path opacity=\".32\" d=\"M4 19h16v1.8H4z\"/><path d=\"M14.6 4.2a1.8 1.8 0 0 1 2.5 0l1.7 1.7a1.8 1.8 0 0 1 0 2.5L10 17.2l-4.6 1 1-4.6z\"/>",
    "trash":"<path opacity=\".32\" d=\"M6 7h12l-1 12.2a2 2 0 0 1-2 1.8H9a2 2 0 0 1-2-1.8z\"/><rect x=\"4\" y=\"5\" width=\"16\" height=\"2.4\" rx=\"1.2\"/><rect x=\"9.5\" y=\"3\" width=\"5\" height=\"2.4\" rx=\"1\"/>",
    "copy":"<rect opacity=\".32\" x=\"3.5\" y=\"3.5\" width=\"12\" height=\"12\" rx=\"3\"/><rect x=\"8.5\" y=\"8.5\" width=\"12\" height=\"12\" rx=\"3\"/>",
    "ext":"<path d=\"M8 16 16 8M9.5 8H16v6.5\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
    "drag":"<g opacity=\".7\"><circle cx=\"9\" cy=\"6\" r=\"1.6\"/><circle cx=\"15\" cy=\"6\" r=\"1.6\"/><circle cx=\"9\" cy=\"12\" r=\"1.6\"/><circle cx=\"15\" cy=\"12\" r=\"1.6\"/><circle cx=\"9\" cy=\"18\" r=\"1.6\"/><circle cx=\"15\" cy=\"18\" r=\"1.6\"/></g>",
    "sort":"<path d=\"M4 7h10M4 12h7M4 17h4M18 5v14M15 16l3 3 3-3\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.9\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
    "filter":"<path d=\"M4 7h16M7 12h10M10 17h4\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
    "mic":"<rect x=\"9\" y=\"3\" width=\"6\" height=\"11.5\" rx=\"3\"/><path d=\"M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
    "send":"<path opacity=\".32\" d=\"M4 11.5 20 4l-5.5 16-3-6.5z\"/><path d=\"M11.5 13.5 20 4l-8.5 9.5z\"/>",
    "up2":"<path opacity=\".32\" d=\"M3 10h3.5v10H3z\"/><path d=\"M8 10 11.5 3c1.7 0 2.6 1.1 2.3 2.8L13.3 9H19a2 2 0 0 1 2 2.3l-1.2 7a2 2 0 0 1-2 1.7H8z\"/>",
    "down2":"<g transform=\"rotate(180 12 12)\"><path opacity=\".32\" d=\"M3 10h3.5v10H3z\"/><path d=\"M8 10 11.5 3c1.7 0 2.6 1.1 2.3 2.8L13.3 9H19a2 2 0 0 1 2 2.3l-1.2 7a2 2 0 0 1-2 1.7H8z\"/></g>",
    "info":"<circle opacity=\".32\" cx=\"12\" cy=\"12\" r=\"9\"/><rect x=\"11\" y=\"10.5\" width=\"2\" height=\"6.5\" rx=\"1\"/><circle cx=\"12\" cy=\"7.6\" r=\"1.3\"/>",
    "warn":"<path opacity=\".32\" d=\"M10.3 3.9a2 2 0 0 1 3.4 0l7.6 13.2a2 2 0 0 1-1.7 3H4.4a2 2 0 0 1-1.7-3z\"/><rect x=\"11\" y=\"8.5\" width=\"2\" height=\"6\" rx=\"1\"/><circle cx=\"12\" cy=\"17\" r=\"1.3\"/>",
    "cal":"<rect opacity=\".32\" x=\"3.5\" y=\"5\" width=\"17\" height=\"15.5\" rx=\"3\"/><rect x=\"3.5\" y=\"5\" width=\"17\" height=\"4.5\" rx=\"2\"/><rect x=\"7\" y=\"2.8\" width=\"2\" height=\"4.4\" rx=\"1\"/><rect x=\"15\" y=\"2.8\" width=\"2\" height=\"4.4\" rx=\"1\"/>",
    "refresh":"<path d=\"M19 12a7 7 0 1 1-2.1-5M19 4.5V8h-3.5\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
    "upload":"<path d=\"M12 15V4M7.5 8.5 12 4l4.5 4.5M5 15v3.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V15\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
    "download":"<path d=\"M12 4v11M7.5 10.5 12 15l4.5-4.5M5 15v3.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V15\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
    "bs":"<path opacity=\".32\" d=\"M8.5 5H19a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H8.5L2.5 12z\"/><path d=\"M11 9.5l5 5M16 9.5l-5 5\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.9\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
    "face":"<path d=\"M8 4H6a2 2 0 0 0-2 2v2M16 4h2a2 2 0 0 1 2 2v2M8 20H6a2 2 0 0 1-2-2v-2M16 20h2a2 2 0 0 0 2-2v-2M9 9.5v1M15 9.5v1M12 9.5V13h-1M9.5 15.5a3.5 3.5 0 0 0 5 0\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
    "lock":"<rect opacity=\".32\" x=\"4.5\" y=\"10\" width=\"15\" height=\"11\" rx=\"3\"/><path d=\"M8 10V7.5a4 4 0 0 1 8 0V10\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><circle cx=\"12\" cy=\"15.5\" r=\"1.8\"/>",
    "sparkle":"<path d=\"M11 3c.6 4 2.6 6 6.5 6.6-3.9.6-5.9 2.6-6.5 6.6-.6-4-2.6-6-6.5-6.6C8.4 9 10.4 7 11 3z\"/><path opacity=\".45\" d=\"M18 14c.3 2 1.2 2.9 3 3.2-1.8.3-2.7 1.2-3 3.2-.3-2-1.2-2.9-3-3.2 1.8-.3 2.7-1.2 3-3.2z\"/>",
    "people":"<circle opacity=\".32\" cx=\"16.6\" cy=\"8.6\" r=\"2.8\"/><path opacity=\".32\" d=\"M15.4 13.5a5 5 0 0 1 6.1 4.9v1.1h-4.4v-.5a7.4 7.4 0 0 0-1.7-5.5z\"/><circle cx=\"9\" cy=\"8\" r=\"3.4\"/><path d=\"M2.8 19.4a6.2 6.2 0 0 1 12.4 0v.6H2.8z\"/>",
    "split":"<path opacity=\".32\" d=\"M5 3h14v17.5l-2.3-1.5-2.3 1.5-2.4-1.5-2.3 1.5-2.4-1.5L5 20.5z\"/><path d=\"M12 3.5v14.5\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M8 8h1.6M8 11.5h1.6M14.4 8H16M14.4 11.5H16\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
    "clock":"<circle opacity=\".32\" cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M12 7.5V12l3 2\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
    "logout":"<path d=\"M14 4h3.5A1.5 1.5 0 0 1 19 5.5v13a1.5 1.5 0 0 1-1.5 1.5H14M10 8l-4 4 4 4M6 12h9\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.9\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
    "link":"<path d=\"M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.9\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
    "grip":"<rect x=\"9\" y=\"4\" width=\"6\" height=\"2\" rx=\"1\"/>",
    "radioOn":"<circle cx=\"12\" cy=\"12\" r=\"9\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\"/><circle cx=\"12\" cy=\"12\" r=\"5\"/>",
    "radioOff":"<circle cx=\"12\" cy=\"12\" r=\"9\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" opacity=\".45\"/>",
    "boxOn":"<rect x=\"3.5\" y=\"3.5\" width=\"17\" height=\"17\" rx=\"5\"/><path d=\"M8 12.2l2.8 2.8L16.5 9\" fill=\"none\" stroke=\"var(--surface)\" stroke-width=\"2.2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
    "boxOff":"<rect x=\"4\" y=\"4\" width=\"16\" height=\"16\" rx=\"4.5\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" opacity=\".45\"/>"}
  const EMOJI = {"🍔":"food","🍽":"food","🍱":"food","🍜":"food","🍕":"food","🥗":"food","🍚":"food","☕":"coffee","🧋":"coffee","🚗":"car","🚕":"car","⛽":"fuel","🏍":"motorbike","🚆":"train","🚇":"train","🚌":"train","🚄":"train","🛍":"shopping","🛒":"basket","💊":"health","🩺":"health","🏥":"health","🎬":"ticket","🎟":"ticket","🎮":"game","🎵":"music","⚡":"bolt","💡":"bolt","💧":"water","🌐":"internet","📺":"tv","🏠":"home","🏡":"home","🎁":"gift","✈":"travel","🗺":"travel","🏖":"travel","🎓":"education","📚":"education","📖":"education","🐾":"pet","🐶":"pet","🐱":"pet","🛡":"shield","💼":"salary","💻":"laptop","📦":"other","🏦":"bank","💵":"cash","💸":"cash","📱":"ewallet","👛":"wallet","💰":"moneybag","💳":"card","🥇":"gold","🪙":"coins","₿":"crypto","💱":"fcd","📈":"invest","🎯":"target","🔁":"recurring","📅":"calendar","🗓":"calendar","🧾":"receipt","📋":"clipboard","⭐":"star","🏪":"store","🏷":"tag","💎":"privilege","👥":"people","🤝":"people","🧪":"flask","💬":"chat","🧭":"compass","🔒":"lock","🔑":"key","🎲":"game","🕹":"game","👾":"game","🏛":"tax","🧮":"tax","🧸":"toy","🪀":"toy","🪁":"toy","👕":"clothes","👗":"clothes","👔":"clothes","👖":"clothes","👚":"clothes","🧥":"clothes","👟":"clothes","👠":"clothes","🩳":"clothes","🧴":"household","🧻":"household","🧼":"household","🧽":"household","🪥":"household","🎉":"party","🎊":"party","🥳":"party","🎂":"party","🧖":"spa","💆":"spa","🪷":"spa","🧘":"spa","🤑":"moneybag","❤":"heart","♥":"heart","💖":"heart","💗":"heart","💕":"heart","🙏":"heart","💄":"beauty","💅":"beauty","💇":"beauty","💈":"beauty","🏋":"fitness","💪":"fitness","🏃":"fitness","⚽":"fitness","🏸":"fitness","🏊":"fitness","🚴":"bicycle","🎾":"fitness","🏀":"fitness","👶":"baby","🍼":"baby","🧒":"baby","👧":"baby","👦":"baby","🛵":"motorbike","🛺":"motorbike","🍺":"drink","🍻":"drink","🍷":"drink","🥂":"drink","🍸":"drink","🍹":"drink","🥃":"drink","🧁":"dessert","🍰":"dessert","🍦":"dessert","🍩":"dessert","🍪":"dessert","🍫":"dessert","🍨":"dessert","🍧":"dessert","🛋":"furniture","🪑":"furniture","🛏":"furniture","🐷":"piggy","🐖":"piggy","🎰":"lottery","🍀":"lottery","🎶":"music","🎧":"electronics","🎸":"music","🎤":"music","🎹":"music","🪴":"plant","🌱":"plant","🌿":"plant","🌳":"plant","🌷":"plant","💐":"plant","🚚":"parcel","📮":"parcel","🧺":"laundry","🫧":"laundry","🍳":"cooking","🥘":"food","🍛":"food","🍣":"food","🍲":"food","🥟":"food","🍞":"food","🥐":"food","🍗":"food","🥩":"food","🍵":"coffee","🥤":"coffee","💉":"health","🦷":"health","🩹":"health","🚢":"travel","⛴":"travel","🏨":"travel","🧳":"travel","🏝":"travel","🅿":"car","🚙":"car","🚍":"train","🚎":"train","📞":"phone","☎":"phone","🏧":"bank","💹":"invest","📊":"invest","🐕":"pet","🐈":"pet","🐟":"pet","🏫":"education","✏":"education","📝":"education","🚿":"water","👯":"people","👨":"people","👩":"people","👪":"people","👫":"people","👤":"user","🔧":"wrench","🛠":"wrench","🔨":"wrench","💌":"envelope","💲":"cashback","✉":"envelope","📧":"envelope","🖥":"electronics","🖨":"electronics","⌨":"electronics","🖱":"electronics","📟":"electronics","🎙":"electronics","🔌":"appliance","🧊":"appliance","📷":"camera","📸":"camera","📹":"camera","🔪":"cooking","🥄":"cooking","💍":"jewelry","📿":"jewelry","⌚":"watch","⏱":"watch","🎨":"art","🖌":"art","🖍":"art","🧵":"art","🧶":"art","🚲":"bicycle","📣":"ads","📢":"ads"}
  const WALLET_TYPE = {"bank":"bank","savings":"bank","cash":"cash","ewallet":"ewallet","credit":"card","gold":"gold","crypto":"crypto","fcd":"fcd","investment":"invest","invest":"invest","bnpl":"installment","loan":"loan"}
  const GRAD = 'mtg-'

  function has (name) { return Object.prototype.hasOwnProperty.call(ICO, name) }

  function normalizeEmoji (value) {
    // Drop variation selectors, ZWJ sequences and skin tones so '🛍️' and '🛍' match.
    return String(value || '').replace(/[\uFE0E\uFE0F]/g, '').replace(/[\u{1F3FB}-\u{1F3FF}]/gu, '').split('\u200D')[0].trim()
  }

  function keyForEmoji (value) {
    const key = EMOJI[normalizeEmoji(value)]
    return key || null
  }

  // Category names, tried only when the stored emoji gives no specific tile
  // (unknown emoji, none, or the generic box). First match wins, so the
  // narrower words come before the wider ones ('สาธารณูปโภค' before 'อุปโภค').
  const LABEL = [
    ['cooking', /ทำอาหาร|ทำกับข้าว|วัตถุดิบอาหาร|เครื่องครัว|ห้องครัว|cooking|kitchen/i],
    ['tax', /ภาษี|\btax/i],
    ['cashback', /cash ?back|เงินคืน|แคชแบ็?ก/i],
    ['receipt', /สาธารณูปโภค|ค่าบริการ|บิล|\bbills?\b|utilit/i],
    ['parcel', /ต้นทุน|สต็อก|สต๊อก|วัตถุดิบ|พัสดุ|ค่าส่ง|shipping|inventory/i],
    ['store', /ขายของ|ขายสินค้า|ยอดขาย|ร้านค้า|\bsales?\b/i],
    ['ads', /โฆษณา|การตลาด|ยิงแอด|\bads?\b|marketing|advertis/i],
    ['lottery', /หวย|ลอตเตอรี่|ล็อตเตอรี่|สลาก|lotter/i],
    ['appliance', /เครื่องใช้ไฟฟ้า|ตู้เย็น|แอร์|appliance/i],
    ['electronics', /อิเล็กทรอนิก|อิเล็คทรอนิก|แกดเจ็ต|แก็ดเจ็ต|ไอที|คอมพิวเตอร์|electronic|gadget|computer|\bit\b/i],
    ['camera', /กล้อง|ถ่ายรูป|ถ่ายภาพ|camera|photo/i],
    ['game', /เกม|\bgames?\b|gaming/i],
    ['toy', /ของเล่น|อาร์ตทอย|art ?toy|\btoys?\b|กาชา|gacha/i],
    ['art', /งานอดิเรก|ศิลปะ|วาดรูป|งานฝีมือ|hobby|\bart\b|craft/i],
    ['jewelry', /เครื่องประดับ|จิวเวลรี่|แหวน|สร้อย|jewel|accessor/i],
    ['watch', /นาฬิกา|\bwatch/i],
    ['clothes', /เสื้อผ้า|แฟชั่น|รองเท้า|เครื่องแต่งกาย|cloth|fashion|apparel/i],
    ['beauty', /ความงาม|เสริมสวย|เครื่องสำอาง|สกินแคร์|ทำผม|ตัดผม|ทำเล็บ|beauty|cosmetic|skincare|salon/i],
    ['spa', /ผ่อนคลาย|สปา|นวด|\bspa\b|massage|relax/i],
    ['household', /อุปโภค|ของใช้|household|toiletr|grocer/i],
    ['party', /ปาร์ตี้|สังสรรค์|งานเลี้ยง|party/i],
    ['drink', /เหล้า|เบียร์|แอลกอฮอล์|alcohol|beer|\bbar\b/i],
    ['dessert', /ขนม|ของหวาน|เบเกอรี่|dessert|bakery|snack/i],
    ['coffee', /กาแฟ|ชานม|เครื่องดื่ม|coffee|cafe|drink/i],
    ['food', /อาหาร|ข้าว|\bfood|meal/i],
    ['fuel', /น้ำมัน|เติมแก๊ส|fuel|petrol|gasoline/i],
    ['motorbike', /มอเตอร์ไซค์|มอไซค์|motorbike|motorcycle|scooter/i],
    ['train', /รถไฟ|รถเมล์|รถทัวร์|บีทีเอส|ขนส่งสาธารณะ|\bbts\b|\bmrt\b|train|metro|\bbus\b/i],
    ['car', /เดินทาง|รถ|ทางด่วน|ที่จอด|แท็กซี่|transport|taxi|parking|toll/i],
    ['travel', /ท่องเที่ยว|เที่ยว|ทริป|travel|trip|holiday|vacation/i],
    ['bicycle', /จักรยาน|bicycle|\bbikes?\b|cycling/i],
    ['fitness', /ฟิตเนส|ออกกำลัง|กีฬา|ยิม|fitness|\bgym|sport|workout/i],
    ['health', /สุขภาพ|โรงพยาบาล|หมอ|ทันตกรรม|ค่ายา|health|medic|hospital|clinic|dental/i],
    ['shield', /ประกัน|insurance/i],
    ['baby', /ทารก|เด็กเล็ก|ของลูก|ค่าลูก|baby|\bkids?\b|child/i],
    ['pet', /สัตว์เลี้ยง|หมา|แมว|\bpets?\b|\bdogs?\b|\bcats?\b/i],
    ['education', /การศึกษา|ค่าเทอม|เรียน|หนังสือ|คอร์ส|education|school|course|tuition|books?/i],
    ['heart', /ทำบุญ|บริจาค|การกุศล|donat|charity|merit/i],
    ['envelope', /ซองงาน|งานแต่ง|งานบวช|wedding/i],
    ['gift', /ของขวัญ|ของฝาก|\bgifts?\b|present/i],
    ['people', /เพื่อน|ครอบครัว|พ่อแม่|คนรัก|แฟน|friend|family|parent/i],
    ['user', /ตัวเอง|ส่วนตัว|personal|myself/i],
    ['furniture', /เฟอร์นิเจอร์|ตกแต่งบ้าน|furniture|decor/i],
    ['laundry', /ซักรีด|ซักผ้า|laundry/i],
    ['plant', /ต้นไม้|สวน|plants?\b|garden/i],
    ['wrench', /ซ่อม|repair|maint/i],
    ['home', /ที่อยู่|บ้าน|คอนโด|หอพัก|ค่าเช่า|ค่าส่วนกลาง|housing|\brent\b|condo/i],
    ['bolt', /ค่าไฟ|ไฟฟ้า|electric/i],
    ['water', /ค่าน้ำ|ประปา|\bwater\b/i],
    ['internet', /อินเทอร์เน็ต|เน็ต|wifi|internet|broadband/i],
    ['phone', /มือถือ|โทรศัพท์|ค่าโทร|mobile|phone/i],
    ['tv', /สตรีมมิ่ง|สตรีมมิง|ดูหนัง|netflix|youtube|stream/i],
    ['music', /เพลง|คอนเสิร์ต|ดนตรี|music|concert|spotify/i],
    ['ticket', /บันเทิง|หนัง|entertain|movie|cinema/i],
    ['recurring', /สมาชิก|subscri/i],
    ['loan', /หนี้|ผ่อน|สินเชื่อ|\bloans?\b|\bdebt/i],
    ['interest', /ดอกเบี้ย|ค่าธรรมเนียม|interest|\bfees?\b/i],
    ['coins', /ปันผล|dividend/i],
    ['piggy', /เงินออม|ออมเงิน|เก็บเงิน|savings?/i],
    ['invest', /ลงทุน|หุ้น|กองทุน|invest|stock|fund/i],
    ['salary', /เงินเดือน|ค่าจ้าง|ค่าแรง|salary|wage|payroll/i],
    ['laptop', /ฟรีแลนซ์|freelance|โน้ตบุ๊ก|โน๊ตบุ๊ค|laptop/i],
    ['star', /โบนัส|รางวัล|bonus|reward|prize/i],
    ['shopping', /ช้อป|กระเป๋า|shopping/i]
  ]

  function keyForLabel (value) {
    const text = String(value || '').trim()
    if (!text) return null
    const hit = LABEL.find(([, re]) => re.test(text))
    return hit ? hit[0] : null
  }

  // One emoji that draws this tile, for pickers that still store emoji.
  function emojiFor (name) {
    for (const e in EMOJI) if (EMOJI[e] === name) return e
    return null
  }

  function iconFor (entity, fallback) {
    const e = entity || {}
    if (e.iconKey && has(e.iconKey)) return e.iconKey
    const fromEmoji = keyForEmoji(e.icon) || (e.icon && has(e.icon) ? e.icon : null)
    if (fromEmoji && fromEmoji !== 'other') return fromEmoji
    // Only categories carry `label`; wallets and merchants keep their own rules.
    const fromLabel = keyForLabel(e.label)
    if (fromLabel) return fromLabel
    if (fromEmoji) return fromEmoji
    if (e.type && WALLET_TYPE[e.type]) return WALLET_TYPE[e.type]
    return fallback && has(fallback) ? fallback : 'other'
  }

  function paint (markup, hue) {
    return markup.replace(/(fill|stroke)="(?:([a-z]+)\.)?([DLMW])"/g, (m, attr, other, tone) => {
      const p = HUE[other || hue] || HUE[hue]
      return attr + '="' + (tone === 'D' ? p[2] : tone === 'L' ? p[0] : tone === 'M' ? p[1] : '#FFFFFF') + '"'
    })
  }

  // Wallet colours are user data: accept only plain colour syntax.
  function safeColor (value) {
    const v = String(value || '').trim()
    return /^#[0-9a-f]{3,8}$/i.test(v) || /^(rgb|hsl)a?\([0-9.,%\s]+\)$/i.test(v) ? v : ''
  }

  // Bare 2.5D svg. Needs ensureDefs() once per document for the face gradients.
  function svg (name, px) {
    const def = ICO[name] || ICO.other
    const size = Number(px) || 28
    const hue = def[0], face = def[1], detail = def[2] || ''
    return '<svg class="cm-ico" viewBox="0 0 24 24" width="' + size + '" height="' + size + '" aria-hidden="true" focusable="false">' +
      '<g transform="translate(0 1.3)" fill="' + HUE[hue][2] + '">' + face + '</g>' +
      '<g fill="url(#' + GRAD + hue + ')">' + face + '</g>' + paint(detail, hue) + '</svg>'
  }

  // 2.5D icon on an --elevated tile. size: '' (42px) | 'sm' | 'lg' | 'xl'
  function tile (name, opts) {
    const o = opts || {}
    const px = { sm: 22, lg: 38, xl: 54 }[o.size] || 28
    const cls = 'cm-tile' + (o.size ? ' ' + o.size : '')
    const color = safeColor(o.dot)
    const dot = color ? '<i class="cm-tile-dot" style="--wallet-color:' + color + '"></i>' : ''
    return '<span class="' + cls + '">' + svg(has(name) ? name : 'other', px) + dot + '</span>'
  }

  function glyph (name, px) {
    const size = Number(px) || 22
    return '<svg class="cm-gl" viewBox="0 0 24 24" width="' + size + '" height="' + size + '" fill="currentColor" aria-hidden="true" focusable="false">' + (GL[name] || '') + '</svg>'
  }

  function ensureDefs (doc) {
    const d = doc || root.document
    if (!d || !d.body || d.getElementById('mt-icon-defs')) return
    const stops = Object.keys(HUE).map(k => '<linearGradient id="' + GRAD + k + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + HUE[k][0] + '"/><stop offset=".62" stop-color="' + HUE[k][1] + '"/></linearGradient>').join('')
    d.body.insertAdjacentHTML('afterbegin', '<svg id="mt-icon-defs" width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false"><defs>' + stops + '</defs></svg>')
  }

  const api = Object.freeze({
    tile, svg, glyph, iconFor, keyForEmoji, keyForLabel, emojiFor, has, ensureDefs,
    names: Object.freeze({ icons: Object.freeze(Object.keys(ICO)), glyphs: Object.freeze(Object.keys(GL)) })
  })

  if (root && root.document) {
    if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', () => ensureDefs())
    else ensureDefs()
  }
  if (root) root.MTIcons = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof window !== 'undefined' ? window : globalThis)
