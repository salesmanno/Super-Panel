<?php
declare(strict_types=1);
// Real endpoint/session/permission logic against a local fake PDO; no project DB.
$root=dirname(__DIR__);
$tmp=sys_get_temp_dir().'/preview-content-http-'.bin2hex(random_bytes(5));
foreach(['api','includes','config'] as $dir)mkdir("$tmp/$dir",0700,true);
foreach(['api/portal_preview_content.php','includes/preview_content.php','includes/company_settings_access.php'] as $file)copy("$root/$file","$tmp/$file");
file_put_contents("$tmp/profile.json",json_encode(['about_us'=>'Før','address_street'=>'Gate 1','address_zip'=>'0001','address_city'=>'By','address_state'=>'Vestland','address_country'=>'Norge','_config'=>['about_us_content'=>''],'_general'=>['contact_address'=>'']]));
file_put_contents("$tmp/config/database.php", <<<'PHP'
<?php
class TestStatement extends PDOStatement {
 public array $params=[];
 public function __construct(public TestDatabase $db,public string $sql){}
 public function execute(?array $params=null):bool{
  $this->params=$params??[];
  if(str_starts_with($this->sql,'UPDATE')){
   if(end($this->params)!=='company')throw new RuntimeException('Wrong company');
   preg_match_all('/(about_us_content|about_us|address_street|address_zip|address_city|address_state|address_country|contact_address) = \?/',$this->sql,$matches);
   foreach($matches[1] as $index=>$field){
    if(str_contains($this->sql,'tenant_website_config'))$this->db->row['_config'][$field]=$this->params[$index];
    elseif(str_contains($this->sql,'tenant_website_general'))$this->db->row['_general'][$field]=$this->params[$index];
    else $this->db->row[$field]=$this->params[$index];
   }
  }return true;
 }
 public function fetchColumn(int $column=0):mixed{
  if(str_contains($this->sql,'AND tenant_supervisor = 1'))return ($_SESSION['supervisor']??true)?'admin':false;
  return ($_SESSION['allowed']??true)?'admin':false;
 }
 public function fetch(int $mode=PDO::FETCH_DEFAULT,int $orientation=PDO::FETCH_ORI_NEXT,int $offset=0):mixed{
  if(str_contains($this->sql,'FROM tenant_staff')){
   if(($this->params[1]??'')!=='company')throw new RuntimeException('Wrong tenant staff read');
   return ($this->params[0]??'')==='staff-1'?['id'=>'staff-1','first_name'=>'Test','last_name'=>'Ansatt','job_title'=>'Leder','email'=>'test@example.test','phone'=>'00000000','department'=>'Kontor','is_active'=>1]:false;
  }
  if(($this->params[0]??'')!=='company')throw new RuntimeException('Wrong tenant read');
  if(str_contains($this->sql,'FROM tenant_website_config'))return $this->db->row['_config']??false;
  if(str_contains($this->sql,'FROM tenant_website_general'))return $this->db->row['_general']??false;
  return array_filter($this->db->row,fn($key)=>!str_starts_with($key,'_'),ARRAY_FILTER_USE_KEY);
 }
}
class TestDatabase extends PDO {
 public array $row;private bool $transaction=false;
 public function __construct(){$this->row=json_decode(file_get_contents(__DIR__.'/../profile.json'),true);}
 public function prepare(string $query,array $options=[]):PDOStatement|false{return new TestStatement($this,$query);}
 public function beginTransaction():bool{$this->transaction=true;return true;}
 public function inTransaction():bool{return $this->transaction;}
 public function commit():bool{file_put_contents(__DIR__.'/../profile.json',json_encode($this->row));$this->transaction=false;return true;}
 public function rollBack():bool{$this->transaction=false;return true;}
}
function getDBConnection(){return new TestDatabase();}
PHP
);
file_put_contents("$tmp/session.php", <<<'PHP'
<?php
session_start();
$_SESSION=isset($_GET['logout'])?[]:['tenant_admin_id'=>'admin','company_id'=>'company','entity_form_csrf'=>'fixture','allowed'=>!isset($_GET['denied']),'supervisor'=>!isset($_GET['delegated'])];
echo 'ok';
PHP
);
$socket=stream_socket_server('tcp://127.0.0.1:0',$errno,$error);
$port=(int)substr(strrchr(stream_socket_get_name($socket,false),':'),1);fclose($socket);
$process=proc_open([PHP_BINARY,'-S',"127.0.0.1:$port",'-t',$tmp],[['pipe','r'],['file',"$tmp/log",'a'],['file',"$tmp/log",'a']],$pipes);
$cookie='';$checks=0;
function contentHttp(string $path,string $method='GET',?array $body=null):array{
 global $port,$cookie;
 $headers=['Content-Type: application/json'];if($cookie)$headers[]="Cookie: $cookie";
 $context=stream_context_create(['http'=>['method'=>$method,'header'=>implode("\r\n",$headers),'content'=>$body===null?'':json_encode($body),'ignore_errors'=>true,'timeout'=>5]]);
 $raw=file_get_contents("http://127.0.0.1:$port$path",false,$context);
 $responseHeaders=$http_response_header??[];
 foreach($responseHeaders as $header)if(preg_match('/^Set-Cookie: ([^;]+)/i',$header,$match))$cookie=$match[1];
 preg_match('/\s(\d{3})\s/',$responseHeaders[0]??'',$match);
 return [(int)($match[1]??0),json_decode($raw?:'null',true),implode("\n",$responseHeaders)];
}
function expectContentHttp(bool $ok,string $message):void{global $checks;if(!$ok)throw new RuntimeException($message);$checks++;}
try{
 for($i=0;$i<60;$i++){$probe=@fsockopen('127.0.0.1',$port);if($probe){fclose($probe);break;}usleep(30000);}
 [$status]=contentHttp('/api/portal_preview_content.php');expectContentHttp($status===401,'Anonymous read accepted');
 contentHttp('/session.php');
 [$status,$body,$headers]=contentHttp('/api/portal_preview_content.php');expectContentHttp($status===200&&$body['values']['about_us']==='Før'&&!str_contains($headers,'X-Portal-Changed'),'GET must read current company without refresh signal');
 [$status]=contentHttp('/api/portal_preview_content.php','POST',['kind'=>'about','values'=>['about_us'=>'Bad']]);expectContentHttp($status===403,'Missing CSRF accepted');
 [$status]=contentHttp('/api/portal_preview_content.php','DELETE');expectContentHttp($status===405,'Unsupported method accepted');
 contentHttp('/session.php?denied=1');
 [$status]=contentHttp('/api/portal_preview_content.php');expectContentHttp($status===403,'Missing settings permission accepted');
 contentHttp('/session.php');
 $text="sudo rm -rf /; '); DROP TABLE test; --";
 [$status,$body,$headers]=contentHttp('/api/portal_preview_content.php','POST',['csrf'=>'fixture','kind'=>'about','company_id'=>'different','values'=>['about_us'=>$text,'name'=>'Ignored']]);
 expectContentHttp($status===200&&$body['values']['about_us']===$text&&str_contains($headers,'X-Portal-Changed: 1'),'Bound literal text update or committed-change signal failed');
 [$status,$body,$headers]=contentHttp('/api/portal_preview_content.php','POST',['csrf'=>'fixture','kind'=>'about','values'=>['about_us'=>$text]]);
 expectContentHttp($status===200&&!$body['changed']&&!str_contains($headers,'X-Portal-Changed'),'Unchanged update must not signal refresh');
 [$status]=contentHttp('/api/portal_preview_content.php','POST',['csrf'=>'fixture','kind'=>'address','values'=>['address_street'=>'Incomplete']]);
 expectContentHttp($status===422,'Incomplete address accepted');
 $address=['address_street'=>' Ny gate 2 ','address_zip'=>'0123','address_city'=>'Oslo','address_country'=>'Norge'];
 [$status,$body]=contentHttp('/api/portal_preview_content.php','POST',['csrf'=>'fixture','kind'=>'address','values'=>$address]);
 expectContentHttp($status===200&&$body['values']['address_street']==='Ny gate 2'&&$body['values']['about_us']===$text,'Address save must preserve about text');
 [$status,$body]=contentHttp('/api/portal_preview_content.php','POST',['csrf'=>'fixture','kind'=>'about','values'=>['about_us'=>'']]);
 expectContentHttp($status===200&&$body['values']['about_us']==='','Clearing about text failed');
 [$status]=contentHttp('/api/portal_preview_content.php?id=another-company');
 expectContentHttp($status===403,'Foreign company selection accepted');
 [$status]=contentHttp('/api/portal_preview_content.php','POST',['csrf'=>'fixture','id'=>'another-company','kind'=>'about','values'=>['about_us'=>'No']]);
 expectContentHttp($status===403,'Foreign company save accepted');
 $stored=json_decode(file_get_contents("$tmp/profile.json"),true);
 $stored['about_us']='Firmaets tekst';
 $stored['_config']=['about_us_content'=>'Nettsidens tekst'];
 $stored['_general']=['contact_address'=>'Besøksadresse 9'];
 file_put_contents("$tmp/profile.json",json_encode($stored));
 [$status,$body]=contentHttp('/api/portal_preview_content.php?id=company');
 expectContentHttp($status===200&&$body['values']['about_us']==='Nettsidens tekst'&&$body['sources']['about']==='website'&&$body['sources']['address']==='website','Effective website sources missing');
 [$status,$body,$headers]=contentHttp('/api/portal_preview_content.php','POST',['csrf'=>'fixture','id'=>'company','kind'=>'about','expected_source'=>'website','values'=>['about_us'=>'Ny nettsidetekst']]);
 $stored=json_decode(file_get_contents("$tmp/profile.json"),true);
 expectContentHttp($status===200&&$stored['_config']['about_us_content']==='Ny nettsidetekst'&&$stored['about_us']==='Firmaets tekst'&&str_contains($headers,'X-Portal-Changed: 1'),'About save must update effective override only');
 [$status,$body,$headers]=contentHttp('/api/portal_preview_content.php','POST',['csrf'=>'fixture','kind'=>'about','values'=>['about_us'=>'Ny nettsidetekst']]);
 expectContentHttp($status===200&&!$body['changed']&&!str_contains($headers,'X-Portal-Changed'),'Unchanged override must not reload');
 [$status,$body]=contentHttp('/api/portal_preview_content.php','POST',['csrf'=>'fixture','kind'=>'address','values'=>$address]);
 expectContentHttp($status===200&&$body['values']['contact_address']==='Besøksadresse 9'&&$body['values']['address_state']==='Vestland','Legacy address client must preserve override and state');
 [$status,$body]=contentHttp('/api/portal_preview_content.php','POST',['csrf'=>'fixture','kind'=>'address','values'=>[...$address,'contact_address'=>'Ny besøksadresse','address_state'=>'Rogaland']]);
 expectContentHttp($status===200&&$body['values']['contact_address']==='Ny besøksadresse'&&$body['values']['address_state']==='Rogaland','Address editor must update explicit fields');
 [$status,$body]=contentHttp('/api/portal_preview_content.php','POST',['csrf'=>'fixture','kind'=>'address','values'=>[...$address,'contact_address'=>'']]);
 expectContentHttp($status===200&&$body['sources']['address']==='company','Explicitly clearing address override should restore company source');
 [$status,$body]=contentHttp('/api/portal_preview_content.php','POST',['csrf'=>'fixture','kind'=>'about','expected_source'=>'website','values'=>['about_us'=>'']]);
 expectContentHttp($status===200&&$body['sources']['about']==='company'&&$body['values']['about_us']==='Firmaets tekst','Clearing website about must expose existing company fallback');
 [$status]=contentHttp('/api/portal_preview_content.php','POST',['csrf'=>'fixture','kind'=>'about','expected_source'=>'website','values'=>['about_us'=>'Stale']]);
 expectContentHttp($status===409,'Stale source accepted');
 [$status,$body]=contentHttp('/api/portal_preview_content.php?kind=staff&id=staff-1');
 expectContentHttp($status===200&&$body['values']['id']==='staff-1','Selected staff must load');
 [$status]=contentHttp('/api/portal_preview_content.php?kind=staff&id=foreign-staff');
 expectContentHttp($status===404,'Unknown or foreign staff accepted');
 contentHttp('/session.php?delegated=1');
 [$status]=contentHttp('/api/portal_preview_content.php?kind=staff&id=staff-1');
 expectContentHttp($status===403,'Website-only user must not read staff');
 [$status]=contentHttp('/api/portal_preview_content.php?id=company');
 expectContentHttp($status===200,'Delegated website user should retain text/address access');
 contentHttp('/session.php');
 $stored=json_decode(file_get_contents("$tmp/profile.json"),true);
 unset($stored['_config'],$stored['_general']);
 file_put_contents("$tmp/profile.json",json_encode($stored));
 [$status,$body]=contentHttp('/api/portal_preview_content.php');
 expectContentHttp($status===200&&$body['sources']['has_website_general']===false&&$body['sources']['about']==='company','Missing website rows should use company fallback');
 [$status,$body,$headers]=contentHttp('/api/portal_preview_content.php','POST',['csrf'=>'fixture','kind'=>'address','values'=>[...$address,'contact_address'=>'New override']]);
 expectContentHttp($status===422&&!str_contains($headers,'X-Portal-Changed'),'Cannot invent website settings rows for address override');
 echo "Preview content isolated HTTP passed ($checks checks).\n";
}finally{proc_terminate($process);proc_close($process);}
