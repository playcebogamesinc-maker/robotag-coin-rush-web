// Coin Rush (web) has two versions: the 2D top-down game (default, for gameplay testing) and
// the 3D game (`?3d`). Both use the same rails, rider, bot and coin rules.
import './style.css';

if (new URLSearchParams(location.search).has('3d')) void import('./main3d');
else void import('./main2d');
