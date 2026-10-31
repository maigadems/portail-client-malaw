import React, { useEffect, useState } from 'react';
import { Image, View, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useColors } from '../context/ThemeContext';

/**
 * Photo d'un restaurant ou d'un plat, avec un visuel neutre quand il n'y en a
 * pas OU quand elle ne se charge pas (fichier absent, format non décodé par
 * Android comme l'AVIF). Sans ce repli, la carte restait un cadre vide ou
 * déformé.
 */
export default function CoverImage({ source, style = StyleSheet.absoluteFill, iconSize = 40 }) {
  const C = useColors();
  const [failed, setFailed] = useState(false);
  const uri = source?.uri;

  // Une nouvelle URL mérite un nouvel essai.
  useEffect(() => { setFailed(false); }, [uri]);

  if (!source || failed) {
    return (
      <View style={[style, { backgroundColor: C.lightGray, justifyContent: 'center', alignItems: 'center' }]}>
        <Ionicons name="restaurant-outline" size={iconSize} color={C.placeholder} />
      </View>
    );
  }
  return <Image source={source} style={style} resizeMode="cover" onError={() => setFailed(true)} />;
}
