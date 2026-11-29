<?php
declare(strict_types=1);

trait SalesProductImages {
    private function productImages(string $id): array {
        return $this->q('SELECT id,image_url,alt_text,sort_order,is_primary FROM sales_product_images
            WHERE company_id=? AND product_id=? ORDER BY sort_order,id',[$this->company,$id])->fetchAll(PDO::FETCH_ASSOC);
    }
    private static function normalizeProductImages($images): array {
        if(!is_array($images) || !array_is_list($images) || count($images)>12)
            throw new InvalidArgumentException('Bruk maksimalt 12 produktbilder.');
        $result=[];$urls=[];$primary=null;
        foreach($images as $index=>$image) {
            if(!is_array($image))throw new InvalidArgumentException('Ugyldig produktbilde.');
            if(!is_string($image['image_url']??null) || (isset($image['alt_text']) && !is_string($image['alt_text'])))
                throw new InvalidArgumentException('Ugyldig bildeadresse eller bildetekst.');
            $url=trim((string)($image['image_url']??''));
            if($url==='' || strlen($url)>500 || preg_match('/[\x00-\x20]/',$url)
                || !(preg_match('~^https?://~i',$url) && filter_var($url,FILTER_VALIDATE_URL)
                    || preg_match('~^/(?!/)~',$url))) {
                throw new InvalidArgumentException('Bruk en gyldig bildeadresse, maksimalt 500 tegn.');
            }
            if(isset($urls[$url]))throw new InvalidArgumentException('Det samme bildet er lagt til flere ganger.');
            $urls[$url]=true;
            $alt=trim((string)($image['alt_text']??''));
            if(mb_strlen($alt)>255)throw new InvalidArgumentException('Bildeteksten kan ha maksimalt 255 tegn.');
            $isPrimary=$image['is_primary']??false;
            if(!in_array($isPrimary,[0,1,'0','1',true,false],true))throw new InvalidArgumentException('Ugyldig valg av hovedbilde.');
            if((bool)$isPrimary) {
                if($primary!==null)throw new InvalidArgumentException('Velg bare ett hovedbilde.');
                $primary=$index;
            }
            $result[]=['image_url'=>$url,'alt_text'=>$alt,'sort_order'=>$index,'is_primary'=>(int)(bool)$isPrimary];
        }
        if($result && $primary===null)$result[0]['is_primary']=1;
        return $result;
    }
    private function saveProductImages(string $product,array $images): void {
        $existing=$this->productImages($product);
        $byUrl=array_column($existing,null,'image_url');
        $retained=[];
        foreach($images as $image) {
            $old=$byUrl[$image['image_url']]??null;
            $id=$old['id']??self::uuid();
            $retained[]=$id;
            if($old) {
                if((string)($old['alt_text']??'')!==$image['alt_text'] || (int)$old['sort_order']!==$image['sort_order'] || (int)$old['is_primary']!==$image['is_primary'])
                    $this->q('UPDATE sales_product_images SET alt_text=?,sort_order=?,is_primary=? WHERE id=? AND company_id=? AND product_id=?',
                        [$image['alt_text'],$image['sort_order'],$image['is_primary'],$id,$this->company,$product]);
            } else {
                $this->q('INSERT INTO sales_product_images(id,company_id,product_id,image_url,alt_text,sort_order,is_primary,created_at)
                    VALUES(?,?,?,?,?,?,?,NOW())',[$id,$this->company,$product,$image['image_url'],$image['alt_text'],$image['sort_order'],$image['is_primary']]);
            }
        }
        foreach($existing as $image)if(!in_array($image['id'],$retained,true))
            $this->q('DELETE FROM sales_product_images WHERE id=? AND company_id=? AND product_id=?',[$image['id'],$this->company,$product]);
    }
}
