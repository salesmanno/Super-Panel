<?php
declare(strict_types=1);
// Only invoked by the disposable, socket-only MySQL test harness.
[$script,$root,$tmp]=$argv;
$socket=$tmp.'/mysql.sock';
if (!file_exists($socket) || filetype($socket)!=='socket') throw new RuntimeException('Disposable MySQL socket required');
$dsn='mysql:unix_socket='.$socket.';dbname=fixture';
$db=new PDO('mysql:unix_socket='.$socket,'root','',[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION]);
$db->exec("CREATE DATABASE fixture; USE fixture;
 CREATE TABLE tenant_companies(id CHAR(36) PRIMARY KEY,is_active TINYINT);
 INSERT INTO tenant_companies VALUES('a',1),('b',1);
 CREATE TABLE tenant_admins(id CHAR(36),company_id CHAR(36),is_active TINYINT,tenant_staff_id CHAR(36),tenant_supervisor TINYINT);
 INSERT INTO tenant_admins VALUES('admin','a',1,NULL,0);
 CREATE TABLE system_modules(id CHAR(36),module_key VARCHAR(50),name VARCHAR(100),is_active TINYINT);
 INSERT INTO system_modules VALUES('news','news','Nyheter',1);
 CREATE TABLE tenant_admin_modules(tenant_admin_id CHAR(36),module_id CHAR(36));
 INSERT INTO tenant_admin_modules VALUES('admin','news');
 CREATE TABLE tenant_company_modules(company_id CHAR(36),module_id CHAR(36),is_active TINYINT);
 CREATE TABLE tenant_announcements(id CHAR(36) PRIMARY KEY,company_id CHAR(36),author_id CHAR(36),title VARCHAR(255),
 content TEXT,image_url TEXT,is_published TINYINT,publish_at DATETIME NULL,expire_at DATETIME NULL,is_pinned TINYINT,
 announcement_type VARCHAR(50),priority INT,created_at DATETIME,updated_at DATETIME);
 CREATE TABLE announcement_products(company_id CHAR(36),announcement_id CHAR(36),output_product_id CHAR(36),
 discount_percent INT,max_quantity INT,expiry_date DATETIME);
 INSERT INTO tenant_announcements(id,company_id,author_id,title,content,is_published,priority)
 VALUES('other','b','other-author','Other tenant','Other tenant',1,5);");
$app=$tmp.'/app';
foreach(['api','config'] as $directory) mkdir($app.'/'.$directory,0700,true);
symlink($root.'/includes',$app.'/includes');
foreach(['create_announcement','update_announcement','toggle_announcement_publish'] as $endpoint) {
 copy($root.'/api/'.$endpoint.'.php',$app.'/api/'.$endpoint.'.php');
}
file_put_contents($app.'/config/database.php','<?php function getDBConnection(){return new PDO('.var_export($dsn,true).',"root","",[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_EMULATE_PREPARES=>false]);}');
file_put_contents($app.'/session.php','<?php session_start();$_SESSION=["tenant_admin_id"=>"admin","company_id"=>"a"];echo "ok";');
$db=null;
$listener=stream_socket_server('tcp://127.0.0.1:0',$errno,$errstr);
$port=(int)substr(strrchr(stream_socket_get_name($listener,false),':'),1);fclose($listener);
$process=proc_open([PHP_BINARY,'-d','display_errors=0','-S','127.0.0.1:'.$port,'-t',$app],
 [0=>['pipe','r'],1=>['file',$tmp.'/php.log','a'],2=>['file',$tmp.'/php.log','a']],$pipes);
$base='http://127.0.0.1:'.$port;$checks=0;
$check=function(bool $ok,string $message)use(&$checks){if(!$ok)throw new RuntimeException($message);$checks++;};
try {
 for($n=0;$n<100;$n++){if(@file_get_contents($base.'/session.php')!==false)break;usleep(50000);}
 file_get_contents($base.'/session.php');$cookie='';
 foreach($http_response_header as $header)if(preg_match('/^Set-Cookie: ([^;]+)/i',$header,$m))$cookie=$m[1];
 $check($cookie!=='','Missing fixture session');
 $request=function(string $endpoint,array $body,bool $authenticated=true)use($base,$cookie):array{
  $context=stream_context_create(['http'=>['method'=>'POST','header'=>"Content-Type: application/json\r\n".($authenticated?"Cookie: $cookie\r\n":''),
   'content'=>json_encode($body),'ignore_errors'=>true,'timeout'=>10]]);
  $raw=file_get_contents($base.'/api/'.$endpoint.'.php',false,$context);
  preg_match('/\s(\d{3})\s/',$http_response_header[0],$m);
  return [(int)$m[1],json_decode($raw,true,512,JSON_THROW_ON_ERROR)];
 };
 $payload=['title'=>'Ny sak','content'=>'Nyhetsinnhold','priority'=>5,'is_published'=>true,'scheduled_publish'=>false];
 [$status,$created]=$request('create_announcement',$payload);
 $check($status===200&&!empty($created['success']),'Unlinked create failed: '.json_encode($created));
 $id=$created['announcement_id'];
 $db=new PDO($dsn,'root','',[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION]);
 $row=$db->query("SELECT * FROM tenant_announcements WHERE company_id='a'")->fetch(PDO::FETCH_ASSOC);
 $check($row['author_id']==='admin'&&(int)$row['is_published']===1,'Account attribution or publication missing');
 $publishedAt=$row['publish_at'];
 $payload['id']=$id;$payload['title']='Endret av konto uten ansatt';
 [$status,$updated]=$request('update_announcement',$payload);
 $check($status===200&&!empty($updated['success']),'Unlinked update failed');
 $row=$db->query("SELECT * FROM tenant_announcements WHERE company_id='a'")->fetch(PDO::FETCH_ASSOC);
 $check($row['title']===$payload['title']&&$row['publish_at']===$publishedAt&&$row['author_id']==='admin','Edit lost title, original author or publication time');
 foreach([0,1] as $published) {
  [$status,$result]=$request('toggle_announcement_publish',['id'=>$id]);
  $check($status===200&&!empty($result['success']),'Unlinked publish toggle failed');
  $check((int)$db->query("SELECT is_published FROM tenant_announcements WHERE company_id='a'")->fetchColumn()===$published,'Toggle status incorrect');
 }
 $payload['is_published']=false;
 [$status,$result]=$request('update_announcement',$payload);
 $check($status===200&&!empty($result['success']),'Unlinked draft save failed');
 $check((int)$db->query("SELECT is_published FROM tenant_announcements WHERE company_id='a'")->fetchColumn()===0,'Hidden edit was published');
 $db->exec("UPDATE tenant_announcements SET author_id='original-author' WHERE company_id='a'");
 [$status]=$request('update_announcement',$payload);
 $check($status===200&&$db->query("SELECT author_id FROM tenant_announcements WHERE company_id='a'")->fetchColumn()==='original-author','Edit replaced original author');
 foreach(['update_announcement','toggle_announcement_publish'] as $endpoint) {
  [$status]=$request($endpoint,array_replace($payload,['id'=>'other']));
  $check($status===404,'Other tenant could be changed');
 }
 [$status,$result]=$request('create_announcement',$payload,false);
 $check(empty($result['success']),'Anonymous create accepted');
 $db->exec('DELETE FROM tenant_admin_modules');
 foreach(['create_announcement','update_announcement','toggle_announcement_publish'] as $endpoint) {
  [$status,$result]=$request($endpoint,$payload);
  $check($status===200&&!empty($result['success']),'Built-in news incorrectly requires a module grant for '.$endpoint);
 }
 $db->exec("UPDATE tenant_admins SET is_active=0 WHERE id='admin'");
 foreach(['create_announcement','update_announcement','toggle_announcement_publish'] as $endpoint) {
  [$status,$result]=$request($endpoint,$payload);
  $check($status===403&&empty($result['success']),'Inactive account still permits '.$endpoint);
 }
 echo "News without employee link: $checks checks passed (create, edit, draft, publish, original author, permissions and tenant isolation).\n";
} finally {
 proc_terminate($process);proc_close($process);
}
