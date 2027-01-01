// ?kamer=CODE is het scherm van een medespeler; anders het hoofdscherm met Spotify.
import(new URLSearchParams(location.search).has('kamer') ? './guest.js' : './app.js');
