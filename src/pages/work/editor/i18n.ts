import tinymce from 'tinymce/tinymce';
import 'tinymce-i18n/langs8/pt-PT'; // regista a tradução no `tinymce` global
import { PT_GAPS } from './i18n-gaps';

tinymce.addI18n('pt-PT', PT_GAPS);
