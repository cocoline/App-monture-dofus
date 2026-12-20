from montures.noms import construire_resultat, nom_valide, normaliser


def test_noms_valides():
    assert nom_valide("FORPOORORPOPO")
    assert nom_valide("MININSAUVSAUV")
    assert nom_valide("MAMDODOAMAMAM")  # bicolore dans les deux sens


def test_noms_invalides():
    assert not nom_valide("XORPOORORPOPO")  # sexe inconnu
    assert not nom_valide("FORPOORORPO")  # trop court
    assert not nom_valide("FZZPOORORPOPO")  # code couleur inconnu
    assert not nom_valide("FORPOSAUVPOPO")  # SAUV seul


def test_normalisation_casse_espaces_accents():
    assert normaliser(" forpo-oror popo ") == "FORPOORORPOPO"
    assert normaliser("FÓRPOORORPOPO") == "FORPOORORPOPO"


def test_nom_coupe_remplace_parent2_par_couleur():
    assert normaliser("FORPOORORPO…") == "FORPOORORORPO"
    assert normaliser("FORPOOROR…") == "FORPOORORORPO"
    assert normaliser("FORPOORORPO...") == "FORPOORORORPO"


def test_nom_coupe_capture():
    assert normaliser("MININSAUVS…") == "MININSAUVSAUV"


def test_nom_coupe_trop_tot_illisible():
    assert normaliser("FORPOOR…") is None


def test_resultat_garde_doublons_et_ordre():
    r = construire_resultat(
        ["FORPOORORPOPO", "FORPOORORPOPO", "MININSAUVSAUV", "F??POORORPOPO"], ["…RORPOPO"]
    )
    assert r == {
        "mounts": ["FORPOORORPOPO", "FORPOORORPOPO", "MININSAUVSAUV"],
        "illisibles": ["F??POORORPOPO", "…RORPOPO"],
    }
